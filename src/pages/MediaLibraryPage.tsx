import { useEffect, useState } from 'react'
import { PageTitleRow } from '../components/ui'
import { deleteMediaAsset, renameMediaAsset, replaceMediaAsset, uploadMediaFiles } from '../features/media-library/actions'
import { uploadFolderFor, usageLocation, type MediaAsset, type MediaCategory, type MediaLibraryScope, type MediaOwnerFilter } from '../features/media-library/catalog'
import { loadMediaCatalog } from '../features/media-library/loadCatalog'
import { MediaLibraryView } from '../features/media-library/MediaLibraryView'
import '../features/media-library/media-library.css'

type Props = {
  scope: MediaLibraryScope
  dealers?: Array<{ id: string; name: string }>
  /** Synthetic catalog for previews. When set, uploads are checked locally and nothing is stored. */
  initialAssets?: MediaAsset[]
  initialNotice?: string | null
  metadataAvailable?: boolean
  /** Preview only. The parent can clear a synthetic logo or banner that used the deleted file. */
  onPreviewDeleted?: (asset: MediaAsset) => void
}

function scopeKey(scope: MediaLibraryScope): string {
  return scope.kind === 'dealer' ? `dealer:${scope.dealerId}` : scope.kind
}

export function MediaLibraryPage({ scope, dealers = [], initialAssets, initialNotice = null, metadataAvailable = false, onPreviewDeleted }: Props) {
  const preview = initialAssets != null
  const [assets, setAssets] = useState<MediaAsset[] | null>(initialAssets ?? null)
  const [notice, setNotice] = useState<string | null>(initialNotice)
  const [namesAvailable, setNamesAvailable] = useState(metadataAvailable || preview)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [owner, setOwner] = useState<MediaOwnerFilter>('all')
  const key = scopeKey(scope)

  useEffect(() => {
    if (preview) return
    let current = true
    void loadMediaCatalog(scope).then((result) => {
      if (!current) return
      setAssets(result.assets)
      setNotice(result.notice)
      setNamesAvailable(result.metadataAvailable)
    }).catch(() => {
      if (current) setError('The Media Library could not be loaded.')
    })
    return () => { current = false }
    // key identifies the signed-in library. scope is the value for that key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, preview])

  async function reload() {
    if (preview) return
    const result = await loadMediaCatalog(scope)
    setAssets(result.assets)
    setNotice(result.notice)
    setNamesAvailable(result.metadataAvailable)
  }

  async function onUpload(files: File[], category: MediaCategory) {
    if (preview) {
      const rejected = files.filter((file) => file.type === 'image/svg+xml' || file.size > 5 * 1024 * 1024)
      setStatus(rejected.length
        ? `${rejected.length} of ${files.length} files were refused. SVG files and files over 5 MB are not uploaded.`
        : `${files.length} file${files.length === 1 ? '' : 's'} accepted in this preview. Nothing was stored.`)
      return
    }
    setBusy(true)
    setError('')
    const result = await uploadMediaFiles({ files, folder: uploadFolderFor(scope, owner), category })
    const failed = result.results.filter((item) => !item.ok)
    setStatus(result.results.map((item) => `${item.file}: ${item.message}`).join(' '))
    if (failed.length === result.results.length && failed.length > 0) setError('None of the files were uploaded.')
    await reload()
    setBusy(false)
  }

  async function onRename(asset: MediaAsset, name: string) {
    if (preview) return
    setBusy(true)
    const result = await renameMediaAsset(asset, name)
    setStatus(result.message)
    if (!result.ok) setError(result.message)
    await reload()
    setBusy(false)
  }

  async function onDelete(asset: MediaAsset) {
    if (preview) {
      setAssets((current) => (current ?? []).filter((item) => item.id !== asset.id))
      const places = asset.usages.map((usage) => usageLocation(usage))
      const message = places.length
        ? `Deleted ${asset.displayName}. It was also removed from ${places.join('; ')}.`
        : `Deleted ${asset.displayName}.`
      setStatus(message)
      setError('')
      onPreviewDeleted?.(asset)
      return { ok: true as const, message }
    }
    setBusy(true)
    setError('')
    const result = await deleteMediaAsset(asset)
    setStatus(result.message)
    if (!result.ok) setError(result.message)
    await reload()
    setBusy(false)
    return result
  }

  async function onReplace(asset: MediaAsset, file: File) {
    if (preview) return
    setBusy(true)
    setError('')
    const result = await replaceMediaAsset(asset, file)
    setStatus(result.message)
    if (!result.ok) setError(result.message)
    await reload()
    setBusy(false)
  }

  const eyebrow = scope.kind === 'dealer' ? scope.dealerName : 'Home Guard Admin'
  const intro = scope.kind === 'dealer'
    ? 'Images for this dealership. Logos and banners already saved here are listed without uploading them again.'
    : 'Home Guard and dealership images in one library. Existing logos and banners are listed from their current files, without copying them.'

  return (
    <div className="page-content">
      <header className="page-header">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <PageTitleRow><h1>Media Library</h1></PageTitleRow>
          <p>{intro}</p>
        </div>
      </header>
      {error ? <div className="portal-alert" role="alert">{error}</div> : null}
      {status ? <p className="media-library__status" role="status">{status}</p> : null}
      {assets ? (
        <MediaLibraryView
          assets={assets}
          scope={scope}
          dealers={dealers}
          mode="page"
          metadataAvailable={namesAvailable}
          notice={notice}
          busy={busy}
          onUpload={onUpload}
          onRename={onRename}
          onDelete={onDelete}
          onReplace={onReplace}
          onOwnerChange={setOwner}
        />
      ) : <div className="data-state" role="status">Loading the Media Library…</div>}
    </div>
  )
}
