import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mergeAppearanceSave } from '../src/utils/doorBuilderAppearance.ts'

test('saved door builder colors are loaded for the signed-in dealer', () => {
  const access = readFileSync('src/hooks/useAccountAccess.ts', 'utf8')
  assert.match(access, /select\('door_builder_appearance'\)/)
  assert.match(access, /appearanceFromStorage\(savedAppearance\.data\?\.door_builder_appearance\)/)
  assert.doesNotMatch(access, /@homeguard|user_id === '|email === '/)
})

test('saving one color keeps the other saved color keys', () => {
  const stored = {
    headerBackground: '#112233',
    footerBackground: '#445566',
    primaryButtonBackground: '#abcdef',
  }
  const changedHeader = mergeAppearanceSave(stored, { headerBackground: '#999999' })
  assert.equal(changedHeader?.headerBackground, '#999999')
  assert.equal(changedHeader?.footerBackground, '#445566')
  assert.equal(changedHeader?.primaryButtonBackground, '#abcdef')

  const clearedHeader = mergeAppearanceSave(stored, { headerBackground: '' })
  assert.equal(clearedHeader?.headerBackground, undefined)
  assert.equal(clearedHeader?.primaryButtonBackground, '#abcdef')
  assert.equal(clearedHeader?.footerBackground, '#445566')
})

test('dealer members see a disabled hint instead of editable company and branding controls', () => {
  const profile = readFileSync('src/pages/DealerCompanyProfilePage.tsx', 'utf8')
  const studio = ['src/pages/BrandingStudioPage.tsx', 'src/components/StudioLogoManager.tsx', 'src/features/branding-studio/logoChoices.ts'].map((file) => readFileSync(file, 'utf8')).join('\n')
  const css = readFileSync('src/styles/brandingStudio.css', 'utf8')
  assert.match(profile, /Only Dealer Admins can change this/)
  assert.match(profile, /fieldset className="studio-lock" disabled=\{!canEditProfile\}/)
  assert.match(studio, /Only Dealer Admins can change this/)
  assert.match(studio, /fieldset className="studio-lock" disabled=\{!canWrite\}/)
  assert.match(css, /fieldset\.studio-lock:disabled :is\(input, select, textarea, button\)/)
  assert.match(studio, /Remove logo/)
  assert.match(studio, /Remove second logo/)
  assert.doesNotMatch(studio, /email === '|user_id === '/)
})
