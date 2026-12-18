import { ModalFrame } from './modal/ModalFrame'

type Props = {
  tone: 'white' | 'black'
  existingUrl: string | null
  previewUrl: string
  width: number
  height: number
  busy?: boolean
  onReplace: () => void
  onCancel: () => void
}

export function LogoVariantPreviewDialog({ tone, existingUrl, previewUrl, width, height, busy = false, onReplace, onCancel }: Props) {
  const label = tone === 'white' ? 'White' : 'Black'
  const surface = tone === 'white' ? 'is-dark' : 'is-light'
  return (
    <ModalFrame
      open
      title={`Replace ${label} logo?`}
      description="Review the new file before it overwrites the stored variant. The original logo is not changed."
      size="md"
      dismissOnBackdrop={false}
      busy={busy}
      onRequestClose={() => { if (!busy) onCancel() }}
      footer={<>
        <button className="button button--outline" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="button button--primary" type="button" disabled={busy} onClick={onReplace}>Replace</button>
      </>}
    >
      <div className="studio-variant-preview">
        {existingUrl ? (
          <figure>
            <figcaption>Current {label}</figcaption>
            <span className={`studio-variant-preview__stage ${surface}`}><img src={existingUrl} alt={`Current ${label} logo`} /></span>
          </figure>
        ) : null}
        <figure>
          <figcaption>New {label}{width && height ? ` · ${width} × ${height} px` : ''}</figcaption>
          <span className={`studio-variant-preview__stage ${surface}`}><img src={previewUrl} alt={`New ${label} logo`} /></span>
        </figure>
      </div>
    </ModalFrame>
  )
}
