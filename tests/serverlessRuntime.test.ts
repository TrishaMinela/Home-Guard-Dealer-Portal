import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import test from 'node:test'
import ts from 'typescript'

const root = new URL('..', import.meta.url).pathname
const apiDir = join(root, 'api')

function specifiers(code: string) {
  const found = new Set<string>()
  const patterns = [
    /(?:import|export)\s+(?:[^'"\n]*?\sfrom\s+)?['"]([^'"]+)['"]/g,
    /import\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) found.add(match[1])
  }
  return [...found]
}

function transpile(sourcePath: string) {
  const source = readFileSync(sourcePath, 'utf8')
  const result = ts.transpileModule(source, {
    fileName: sourcePath,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      importsNotUsedAsValues: ts.ImportsNotUsedAsValues.Remove,
      verbatimModuleSyntax: true,
    },
  })
  return result.outputText
}

/** Emit the same shape Vercel ships: each TypeScript file becomes JavaScript and import specifiers are left unchanged. */
function emitFunction(entry: string, outDir: string) {
  const pending = [entry]
  const seen = new Set<string>()
  const unresolved: string[] = []
  while (pending.length) {
    const sourcePath = pending.pop()
    if (!sourcePath || seen.has(sourcePath)) continue
    seen.add(sourcePath)
    const javascript = transpile(sourcePath)
    const outputPath = join(outDir, relative(root, sourcePath).replace(/\.ts$/, '.js'))
    mkdirSync(dirname(outputPath), { recursive: true })
    writeFileSync(outputPath, javascript)
    for (const specifier of specifiers(javascript)) {
      if (!specifier.startsWith('.')) continue
      const fromDir = dirname(sourcePath)
      if (specifier.endsWith('.ts')) {
        unresolved.push(`${relative(root, sourcePath)} imports ${specifier}`)
        continue
      }
      const target = resolve(fromDir, specifier)
      const typescriptTarget = target.replace(/\.js$/, '.ts')
      if (typescriptTarget.endsWith('.ts') && exists(typescriptTarget)) pending.push(typescriptTarget)
      else if (!exists(target)) unresolved.push(`${relative(root, sourcePath)} imports missing ${specifier}`)
    }
  }
  return { outputPath: join(outDir, relative(root, entry).replace(/\.ts$/, '.js')), unresolved }
}

function exists(path: string) {
  try {
    readFileSync(path)
    return true
  } catch {
    return false
  }
}

function loadCompiled(outputPath: string) {
  const runner = `
    const { pathToFileURL } = await import('node:url')
    try {
      await import(pathToFileURL(${JSON.stringify(outputPath)}).href)
      console.log('loaded')
    } catch (error) {
      console.log(JSON.stringify({ code: error && error.code, message: error && error.message }))
      process.exit(1)
    }
  `
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', runner], {
    cwd: root,
    encoding: 'utf8',
  })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

test('a compiled function that still imports a .ts file is missing at Node runtime', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'portal-broken-fn-'))
  const source = join(outDir, 'probe.ts')
  writeFileSync(source, `import { classifyEmbedAvailability } from './missing-rules.ts'\nexport default function handler() { return classifyEmbedAvailability }\n`)
  const emitted = transpile(source)
  const output = join(outDir, 'probe.js')
  writeFileSync(output, emitted)
  assert.match(emitted, /missing-rules\.ts/)
  const loaded = loadCompiled(output)
  rmSync(outDir, { recursive: true, force: true })
  assert.equal(loaded.status, 1)
  assert.match(loaded.stdout, /ERR_MODULE_NOT_FOUND/)
  assert.match(loaded.stdout, /missing-rules\.ts/)
})

test('every serverless function loads in Node after the Vercel-style compile', () => {
  const entries = readdirSync(apiDir).filter((file) => file.endsWith('.ts')).sort()
  assert.ok(entries.length > 0)
  assert.ok(entries.length <= 13, `${entries.length} functions`)
  const outDir = mkdtempSync(join(root, 'node_modules/.tmp/serverless-'))
  const failures: string[] = []
  try {
    for (const entry of entries) {
      const compiled = emitFunction(join(apiDir, entry), outDir)
      if (compiled.unresolved.length) {
        failures.push(`${entry}: ${compiled.unresolved.join('; ')}`)
        continue
      }
      const loaded = loadCompiled(compiled.outputPath)
      if (loaded.status !== 0) failures.push(`${entry}: ${loaded.stdout || loaded.stderr}`)
    }
    const marketing = readFileSync(join(outDir, 'api/dealer-marketing-context.js'), 'utf8')
    assert.doesNotMatch(marketing, /^import\s+.*embedAvailability/m)
    assert.match(marketing, /import\(\s*['"]\.\/_lib\/embedAvailabilityHandler\.js['"]\s*\)/)
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
  assert.deepEqual(failures, [])
})

test('marketing context and embed availability answer unauthenticated requests without loading each other at startup', async () => {
  const marketing = await import('../api/dealer-marketing-context.ts')
  const embed = await import('../api/_lib/embedAvailabilityHandler.ts')
  async function call(handler: (...args: never[]) => Promise<unknown>, url: string) {
    const response = {
      statusCode: 0,
      headers: {} as Record<string, string>,
      body: '',
      setHeader(name: string, value: string) { this.headers[name] = value },
      end(value?: string) { this.body = value ?? '' },
      json(value: unknown) { this.body = JSON.stringify(value) },
    }
    await handler({ method: 'GET', url, headers: {} } as never, response as never)
    return { status: response.statusCode, body: JSON.parse(response.body) as { error?: string; state?: string } }
  }
  const banners = await call(marketing.default, 'https://portal.local/api/dealer-marketing-context')
  assert.equal(banners.status, 401)
  assert.equal(banners.body.error, 'Authentication required.')
  const availability = await call(embed.handleEmbedAvailability, 'https://portal.local/api/dealer-embed-availability?dealerSlug=euro-tech')
  assert.equal(availability.status, 401)
  assert.equal(availability.body.error, 'Authentication required.')
  assert.equal(availability.body.state, 'not_verified')
})
