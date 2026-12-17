import { useMemo, useState, type ChangeEvent } from 'react'
import { ConfirmationModal } from '../../components/ConfirmationModal'
import { SearchField } from '../../components/ui'
import {
  deleteConfirmationCopy,
  deletionDecision,
  filterMedia,
  formatBytes,
  formatUploaded,
  replacementDecision,
  selectableFor,
  type MediaAsset,
  type MediaCategory,
  type MediaKindFilter,
  type MediaLibraryScope,
  type MediaOwnerFilter,
} from './catalog.ts'
import './media-library.css'

const KINDS: Array<{ id: MediaKindFilter; label: string }> = [
  { id: 'all', label: 'All Media' },
  { id: 'logo', label: 'Logos' },
  { id: 'banner', label: 'Banners' },
  { id: 'other', label: 'Other Images' },
]

type Props = {
  assets: MediaAsset[]
  scope: MediaLibraryScope
  dealers?: Array<{ id: string; name: string }>
  mode: 'page' | 'picker'
  purpose?: 'logo' | 'banner'
  metadataAvailable: boolean
  notice: string | null
  busy?: boolean
  onUpload?: (files: File[], category: MediaCategory) => void
  onRename?: (asset: MediaAsset, name: string) => void
  onDelete?: (asset: MediaAsset) => void | Promise<{ ok: boolean; message: string } | void>
  onReplace?: (asset: MediaAsset, file: File) => void
  onSelected?: (asset: MediaAsset | null) => void
  onOwnerChange?: (owner: MediaOwnerFilter) => void
}

function typeLabel(asset: MediaAsset): string {
  if (asset.svg) return 'SVG'
  if (asset.mime === 'image/png') return 'PNG'
  if (asset.mime === 'image/jpeg') return 'JPEG'
  if (asset.mime === 'image/webp') return 'WebP'
  const name = asset.filename.toLowerCase()
  if (name.endsWith('.png')) return 'PNG'
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'JPEG'
  if (name.endsWith('.webp')) return 'WebP'
  return 'Image'
}

export function MediaLibraryView({
  assets,
  scope,
  dealers = [],
  mode,
  purpose = 'logo',
  metadataAvailable,
  notice,
  busy = false,
  onUpload,
  onRename,
  onDelete,
  onReplace,
  onSelected,
  onOwnerChange,
}: Props) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<MediaKindFilter>('all')
  const [owner, setOwner] = useState<MediaOwnerFilter>('all')
  const [layout, setLayout] = useState<'grid' | 'list'>('grid')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({})
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [confirmError, setConfirmError] = useState('')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [copied, setCopied] = useState('')
  const [category, setCategory] = useState<MediaCategory>('other')

  const shown = useMemo(() => filterMedia(assets, query, kind, owner), [assets, query, kind, owner])
  const selected = assets.find((asset) => asset.id === selectedId) ?? null
  const size = selected ? measured[selected.id] : undefined
  const removal = selected ? deletionDecision(selected) : null
  const replacement = selected ? replacementDecision(selected) : null
  const confirmation = selected ? deleteConfirmationCopy(selected) : null
  const pickerBlocked = mode === 'picker' && selected ? !selectableFor(selected, purpose) : false

  function choose(asset: MediaAsset) {
    setSelectedId(asset.id)
    setNameDraft(null)
    setCopied('')
    setConfirmError('')
    onSelected?.(asset)
  }

  async function confirmDelete() {
    if (!selected || !onDelete || confirmingDelete) return
    setConfirmingDelete(true)
    setConfirmError('')
    try {
      const result = await onDelete(selected)
      if (result && result.ok === false) {
        setConfirmError(result.message)
        return
      }
      setConfirming(false)
    } catch {
      setConfirmError('The image could not be deleted. Nothing was changed.')
    } finally {
      setConfirmingDelete(false)
    }
  }

  async function copyUrl(asset: MediaAsset) {
    const value = asset.publicUrl ?? asset.url
    try {
      await navigator.clipboard.writeText(value)
      setCopied(asset.urlExpires ? 'Copied. This banner link expires.' : 'Copied the image URL.')
    } catch {
      setCopied('The URL could not be copied from this browser.')
    }
  }

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (files.length) onUpload?.(files, category)
  }

  const dealerOptions = new Map<string, string>()
  for (const asset of assets) {
    if (asset.ownerKind === 'dealer' && asset.ownerId) dealerOptions.set(asset.ownerId, asset.ownerName)
  }
  for (const dealer of dealers) dealerOptions.set(dealer.id, dealer.name)
  const ownerOptions = scope.kind === 'super'
    ? [{ id: 'all', label: 'All dealerships' }, { id: 'hgi', label: 'HGI Assets' }, ...[...dealerOptions].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label))]
    : []

  return (
    <div className={`media-library${mode === 'picker' ? ' media-picker' : ''}`}>
      {notice ? <p className="media-library__note" role="status">{notice}</p> : null}
      <div className="media-library__toolbar">
        <div className="media-library__filters">
          <SearchField id={`media-search-${mode}`} label="Search by filename" placeholder="Search by filename" value={query} onChange={setQuery} />
          <div className="media-library__kinds" role="radiogroup" aria-label="Media type">
            {KINDS.map((item) => (
              <button key={item.id} type="button" aria-pressed={kind === item.id} onClick={() => setKind(item.id)}>{item.label}</button>
            ))}
          </div>
          {ownerOptions.length > 0 ? (
            <label className="media-library__owner">Dealership
              <select value={owner} onChange={(event) => { setOwner(event.target.value); onOwnerChange?.(event.target.value) }} aria-label="Dealership">
                {ownerOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          ) : null}
        </div>
        <div className="media-library__view" role="group" aria-label="Layout">
          <button type="button" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}>Grid</button>
          <button type="button" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>List</button>
        </div>
      </div>
      {mode === 'page' && onUpload ? (
        <div className="media-library__upload">
          <label className="button button--primary">Upload Media
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={onFiles} disabled={busy} />
          </label>
          <label className="media-library__owner">Save as
            <select value={category} onChange={(event) => setCategory(event.target.value as MediaCategory)} disabled={busy}>
              <option value="logo">Logos</option>
              <option value="banner">Banners</option>
              <option value="other">Other Images</option>
            </select>
          </label>
          <p className="media-library__note">PNG, JPEG, or WebP. Up to 5 MB each, the same limit as dealer logos. Several files can be chosen at once.</p>
        </div>
      ) : null}
      <div className="media-library__body">
        {shown.length === 0 ? (
          <div className="media-library__empty" role="status">{assets.length === 0 ? 'No images are stored for this library yet.' : 'No images match this search.'}</div>
        ) : layout === 'grid' ? (
          <ul className="media-grid">
            {shown.map((asset) => (
              <li key={asset.id}>
                <button type="button" className="media-card" aria-pressed={asset.id === selectedId} onClick={() => choose(asset)}>
                  <span className="media-card__thumb">{asset.url ? <img src={asset.url} alt="" /> : null}</span>
                  <span className="media-card__name">{asset.displayName}</span>
                  <span className="media-card__meta">{asset.filename}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="media-list">
            {shown.map((asset) => (
              <li key={asset.id}>
                <button type="button" className="media-row" aria-pressed={asset.id === selectedId} onClick={() => choose(asset)}>
                  <span className="media-row__thumb">{asset.url ? <img src={asset.url} alt="" /> : null}</span>
                  <span>
                    <span className="media-row__name">{asset.displayName}</span>
                    <span className="media-row__meta">{asset.filename} · {typeLabel(asset)} · {asset.ownerName}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <aside className="media-preview" aria-label="File preview">
          {selected ? (
            <>
              <div className="media-preview__image">
                <img
                  src={selected.url}
                  alt={selected.displayName}
                  onLoad={(event) => {
                    const width = event.currentTarget.naturalWidth
                    const height = event.currentTarget.naturalHeight
                    if (width > 0 && height > 0) setMeasured((current) => ({ ...current, [selected.id]: { width, height } }))
                  }}
                />
              </div>
              <h2>File details</h2>
              <label>Display name
                <input
                  type="text"
                  value={nameDraft ?? selected.displayName}
                  maxLength={160}
                  readOnly={mode === 'picker' || !selected.metadataId}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onBlur={() => {
                    if (nameDraft != null && nameDraft !== selected.displayName) onRename?.(selected, nameDraft)
                  }}
                />
              </label>
              {!selected.metadataId && mode === 'page' ? <p className="media-preview__reason">{metadataAvailable ? 'This file keeps the name stored with the logo or banner.' : 'Display names are saved after the media library table is applied.'}</p> : null}
              <dl>
                <div><dt>Filename</dt><dd>{selected.filename}</dd></div>
                <div><dt>File type</dt><dd>{typeLabel(selected)}</dd></div>
                <div><dt>Dimensions</dt><dd>{(size?.width ?? selected.width) && (size?.height ?? selected.height) ? `${size?.width ?? selected.width} × ${size?.height ?? selected.height}` : 'Not recorded'}</dd></div>
                <div><dt>Size</dt><dd>{formatBytes(selected.bytes)}</dd></div>
                <div><dt>Uploaded</dt><dd>{formatUploaded(selected.uploadedAt)}</dd></div>
                <div><dt>Dealership</dt><dd>{selected.ownerName}</dd></div>
              </dl>
              {selected.usages.length > 0 ? (
                <div>
                  <strong>Used by</strong>
                  <ul>{selected.usages.map((usage) => <li key={`${usage.kind}-${usage.ownerId}-${usage.label}`}>{usage.label} · {usage.ownerName}</li>)}</ul>
                </div>
              ) : <p className="media-preview__reason">Not used by a logo or banner.</p>}
              {selected.svg ? <p className="media-preview__reason">SVG is listed because it is already saved. New SVG uploads are refused because this Portal does not sanitize them.</p> : null}
              {selected.urlExpires ? <p className="media-preview__reason">This banner template link expires. The file stays in private banner storage.</p> : null}
              {pickerBlocked ? <p className="media-preview__reason">This file cannot be chosen here. Pick a PNG, JPEG, or WebP from Portal logo storage.</p> : null}
              {copied ? <p className="media-library__status" role="status">{copied}</p> : null}
              <div className="media-preview__actions">
                <button type="button" className="button button--outline" onClick={() => void copyUrl(selected)}>Copy Image URL</button>
                {mode === 'page' ? (
                  <>
                    <label className={`button button--outline${!replacement?.allowed || busy ? ' is-disabled' : ''}`}>
                      Replace image
                      <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={!replacement?.allowed || busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onReplace?.(selected, file) }} />
                    </label>
                    <button type="button" className="button button--outline" disabled={!removal?.allowed || busy} onClick={() => { setConfirmError(''); setConfirming(true) }}>Delete</button>
                  </>
                ) : null}
              </div>
              {mode === 'page' && replacement && !replacement.allowed ? <p className="media-preview__reason">{replacement.reason}</p> : null}
              {mode === 'page' && removal && !removal.allowed ? <p className="media-preview__reason">{removal.reason}</p> : null}
            </>
          ) : <p className="media-library__note">Select an image to see its preview, file details, and where it is used.</p>}
        </aside>
      </div>
      <ConfirmationModal
        open={confirming && Boolean(selected)}
        title="Delete this image?"
        message={confirmation?.message ?? ''}
        details={confirmation?.details}
        target={selected?.displayName}
        confirmLabel="Delete Image"
        destructive
        isConfirming={confirmingDelete || busy}
        error={confirmError}
        onCancel={() => { if (!confirmingDelete) { setConfirming(false); setConfirmError('') } }}
        onConfirm={() => { void confirmDelete() }}
      />
    </div>
  )
}
