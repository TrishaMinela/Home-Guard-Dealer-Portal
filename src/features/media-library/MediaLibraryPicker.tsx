import { useEffect, useState } from 'react'
import { Modal } from '../../components/Modal'
import { selectableFor, type MediaAsset, type MediaLibraryScope } from './catalog.ts'
import { loadMediaCatalog } from './loadCatalog.ts'
import { MediaLibraryView } from './MediaLibraryView'

type Props = {
  open: boolean
  scope: MediaLibraryScope
  purpose: 'logo' | 'banner'
  /** When set, the picker lists these assets and does not read storage. Tests and previews pass synthetic files. */
  assets?: MediaAsset[]
  dealers?: Array<{ id: string; name: string }>
  onClose: () => void
  onSelect: (asset: MediaAsset) => void
}

export function MediaLibraryPicker({ open, scope, purpose, assets, dealers, onClose, onSelect }: Props) {
  const [loaded, setLoaded] = useState<MediaAsset[] | null>(assets ?? null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<MediaAsset | null>(null)

  const scopeKey = scope.kind === 'dealer' ? `dealer:${scope.dealerId}` : scope.kind
  useEffect(() => {
    if (!open) return
    setSelected(null)
    if (assets) {
      setLoaded(assets)
      return
    }
    let current = true
    setLoaded(null)
    setError('')
    void loadMediaCatalog(scope).then((result) => {
      if (!current) return
      setLoaded(result.assets)
    }).catch(() => {
      if (current) setError('The Media Library could not be loaded.')
    })
    return () => { current = false }
    // scope is read when the dialog opens. scopeKey covers dealer, HGI, and super admin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scopeKey, assets])

  const chosen = selected && selectableFor(selected, purpose) ? selected : null

  return (
    <Modal
      open={open}
      title="Choose from Media Library"
      description="Search, filter, and preview an image that is already stored. Choosing it fills the field without uploading another copy."
      size="xl"
      onClose={onClose}
      className="media-library-dialog"
      footer={(
        <>
          <button type="button" className="button button--outline" onClick={onClose}>Cancel</button>
          <button type="button" className="button button--primary" disabled={!chosen} onClick={() => { if (chosen) onSelect(chosen) }}>Use this image</button>
        </>
      )}
    >
      {error ? <p className="portal-alert" role="alert">{error}</p> : null}
      {loaded ? (
        <MediaLibraryView mode="picker" purpose={purpose} assets={loaded} scope={scope} dealers={dealers} metadataAvailable notice={null} onSelected={setSelected} />
      ) : open ? <p className="data-state" role="status">Loading the Media Library…</p> : null}
    </Modal>
  )
}
