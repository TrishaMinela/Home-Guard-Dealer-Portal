import { ModalFrame } from './modal/ModalFrame'

type Props = {
  originalUrl: string
  removedUrl: string
  reason: string
  busy?: boolean
  onAccept: () => void
  onKeep: () => void
  onCancel: () => void
}

export function LogoBackgroundDialog({ originalUrl, removedUrl, reason, busy = false, onAccept, onKeep, onCancel }: Props) {
  return (
    <ModalFrame
      open
      title="Flat background removed"
      size="lg"
      className="logo-background-dialog"
      // A choice with consequences for the uploaded file: Cancel, the X or Escape end it, a stray backdrop click does not.
      dismissOnBackdrop={false}
      busy={busy}
      onRequestClose={() => { if (!busy) onCancel() }}
      footer={<>
        <button className="button button--outline" type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="button button--outline" type="button" disabled={busy} onClick={onKeep}>Keep Original</button>
        <button className="button button--primary" type="button" disabled={busy} onClick={onAccept}>Accept Transparent Logo</button>
      </>}
    >
      <p className="logo-background-dialog__intro">{reason} Nothing is saved until you choose. Interior lettering that does not touch the outer edge stays. Cancel closes this preview and does not make either version active.</p>
      <div className="logo-background-dialog__grid">
        <Preview label="Before" url={originalUrl} />
        <Preview label="After, checkerboard" url={removedUrl} checker />
        <Preview label="After, light" url={removedUrl} tone="light" />
        <Preview label="After, dark" url={removedUrl} tone="dark" />
      </div>
    </ModalFrame>
  )
}

function Preview({ label, url, checker, tone }: { label: string; url: string; checker?: boolean; tone?: 'light' | 'dark' }) {
  return (
    <figure className={`logo-background-preview ${checker ? 'is-checker' : ''} ${tone ? `is-${tone}` : ''}`}>
      <figcaption>{label}</figcaption>
      <img src={url} alt="" />
    </figure>
  )
}
