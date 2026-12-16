import {
  EMBED_ENFORCEMENT_NOTICE,
  EMBED_ORIGIN_STATUS,
  EMBED_STORAGE_NOTICE,
  embedOriginStatusLabel,
  planAddEmbedOrigin,
} from '../../src/features/visualizer-install/embedInstall.ts'

export type EmbedOriginRecord = {
  id: string
  dealerId: string
  origin: string
  status: typeof EMBED_ORIGIN_STATUS
  createdAt: string
}

export type EmbedOriginStore = {
  storageReady: boolean
  dealerExists(dealerId: string): Promise<boolean>
  list(dealerId: string): Promise<EmbedOriginRecord[]>
  insert(dealerId: string, origin: string): Promise<EmbedOriginRecord>
  remove(dealerId: string, originId: string): Promise<boolean>
}

export class EmbedStorageMissing extends Error {
  constructor() {
    super('STORAGE_MISSING')
  }
}

export class EmbedOriginDuplicate extends Error {
  constructor() {
    super('DUPLICATE_ORIGIN')
  }
}

export class EmbedOriginLimit extends Error {
  constructor() {
    super('ORIGIN_LIMIT')
  }
}

const DEALER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type EmbedOriginAccess =
  | { allowed: true }
  | { allowed: false; status: 403; message: string }

/** Super Admin only: Home Guard admin and billing access manager. Dealer users are refused. */
export function embedOriginAccess(input: { isHomeGuardAdmin: boolean; isBillingAccessManager: boolean }): EmbedOriginAccess {
  if (input.isHomeGuardAdmin && input.isBillingAccessManager) return { allowed: true }
  return { allowed: false, status: 403, message: 'Super Admin access is required to manage embed domains.' }
}

export type PublicEmbedOrigin = {
  id: string
  origin: string
  status: typeof EMBED_ORIGIN_STATUS
  statusLabel: string
  createdAt: string
}

export function publicEmbedOrigin(row: EmbedOriginRecord): PublicEmbedOrigin {
  return {
    id: row.id,
    origin: row.origin,
    status: EMBED_ORIGIN_STATUS,
    statusLabel: embedOriginStatusLabel(row.status),
    createdAt: row.createdAt,
  }
}

export type EmbedOriginResponse = {
  storageReady: boolean
  portalSyncsToDoorBuilder: false
  enforcement: 'door_builder_hgi_embed_origins'
  origins: PublicEmbedOrigin[]
  notice: string
  saved?: boolean
  checkedOrigin?: string
  error?: string
}

type Authorize = () => Promise<{ authorized: true; userId: string } | { authorized: false; status: 401 | 403 | 500; message: string }>

export type EmbedOriginCommand = {
  method: string | undefined
  dealerId: string
  action?: string
  origin?: unknown
  originId?: unknown
  authorize: Authorize
  store: EmbedOriginStore
}

function response(status: number, body: EmbedOriginResponse) {
  return { status, body }
}

function readyBody(origins: EmbedOriginRecord[], extra: Partial<EmbedOriginResponse> = {}): EmbedOriginResponse {
  return {
    storageReady: true,
    portalSyncsToDoorBuilder: false,
    enforcement: 'door_builder_hgi_embed_origins',
    origins: origins.map(publicEmbedOrigin),
    notice: EMBED_ENFORCEMENT_NOTICE,
    ...extra,
  }
}

function notReady(extra: Partial<EmbedOriginResponse> = {}): EmbedOriginResponse {
  return {
    storageReady: false,
    portalSyncsToDoorBuilder: false,
    enforcement: 'door_builder_hgi_embed_origins',
    origins: [],
    notice: EMBED_STORAGE_NOTICE,
    saved: false,
    ...extra,
  }
}

export async function executeDealerEmbedOriginRequest(command: EmbedOriginCommand) {
  if (command.method !== 'GET' && command.method !== 'POST') {
    return response(405, { ...notReady(), error: 'Method not allowed.' })
  }
  const auth = await command.authorize()
  if (!auth.authorized) return response(auth.status, { ...notReady(), error: auth.message })
  const dealerId = command.dealerId.trim().toLowerCase()
  if (!DEALER_UUID.test(dealerId)) return response(400, { ...notReady(), error: 'A dealer is required.' })

  let dealerExists = false
  try {
    dealerExists = await command.store.dealerExists(dealerId)
  } catch (error) {
    if (error instanceof EmbedStorageMissing) return response(503, notReady())
    return response(500, { ...notReady(), error: 'Embed domains could not be loaded.' })
  }
  if (!dealerExists) return response(404, { ...notReady(), error: 'That dealer was not found.' })

  if (!command.store.storageReady) return response(503, notReady())

  try {
    if (command.method === 'GET') {
      return response(200, readyBody(await command.store.list(dealerId)))
    }
    if (command.action === 'remove') {
      const originId = typeof command.originId === 'string' ? command.originId.trim().toLowerCase() : ''
      if (!DEALER_UUID.test(originId)) return response(400, { ...readyBody(await command.store.list(dealerId)), error: 'Choose a recorded domain to remove.' })
      await command.store.remove(dealerId, originId)
      return response(200, readyBody(await command.store.list(dealerId), { saved: true }))
    }
    if (command.action !== 'add') {
      return response(400, { ...readyBody(await command.store.list(dealerId)), error: 'Choose add or remove.' })
    }
    const current = await command.store.list(dealerId)
    const planned = planAddEmbedOrigin(current.map((row) => row.origin), command.origin)
    if (!planned.ok) return response(400, { ...readyBody(current), error: planned.message })
    await command.store.insert(dealerId, planned.origin)
    return response(200, readyBody(await command.store.list(dealerId), { saved: true, checkedOrigin: planned.origin }))
  } catch (error) {
    if (error instanceof EmbedStorageMissing) {
      const checked = validateChecked(command.origin)
      return response(503, notReady(checked ? { checkedOrigin: checked } : {}))
    }
    if (error instanceof EmbedOriginDuplicate) {
      const current = await command.store.list(dealerId).catch(() => [])
      return response(400, { ...readyBody(current), error: 'That origin is already recorded for this dealer.' })
    }
    if (error instanceof EmbedOriginLimit) {
      const current = await command.store.list(dealerId).catch(() => [])
      return response(400, { ...readyBody(current), error: 'Each dealer can have at most 32 origins, which is the Door Builder limit.' })
    }
    return response(500, { ...notReady(), error: 'Embed domains could not be saved.' })
  }
}

function validateChecked(origin: unknown) {
  const planned = planAddEmbedOrigin([], origin)
  return planned.ok ? planned.origin : undefined
}

export function createMemoryEmbedOriginStore(options: {
  dealers: ReadonlySet<string>
  rows?: EmbedOriginRecord[]
  storageReady?: boolean
}): EmbedOriginStore & { rows: EmbedOriginRecord[] } {
  const rows = options.rows ? [...options.rows] : []
  const storageReady = options.storageReady !== false
  return {
    rows,
    storageReady,
    async dealerExists(dealerId) {
      return options.dealers.has(dealerId)
    },
    async list(dealerId) {
      if (!storageReady) throw new EmbedStorageMissing()
      return rows.filter((row) => row.dealerId === dealerId)
    },
    async insert(dealerId, origin) {
      if (!storageReady) throw new EmbedStorageMissing()
      if (rows.some((row) => row.dealerId === dealerId && row.origin === origin)) throw new EmbedOriginDuplicate()
      if (rows.filter((row) => row.dealerId === dealerId).length >= 32) throw new EmbedOriginLimit()
      const row: EmbedOriginRecord = {
        id: `00000000-0000-4000-8000-${String(rows.length + 1).padStart(12, '0')}`,
        dealerId,
        origin,
        status: EMBED_ORIGIN_STATUS,
        createdAt: '2026-12-16T13:00:00.000Z',
      }
      rows.push(row)
      return row
    },
    async remove(dealerId, originId) {
      if (!storageReady) throw new EmbedStorageMissing()
      const index = rows.findIndex((row) => row.dealerId === dealerId && row.id === originId)
      if (index < 0) return false
      rows.splice(index, 1)
      return true
    },
  }
}
