import type { ChangeEvent } from 'react'

type Props = {
  uploadLabel: string
  accept: string
  disabled?: boolean
  multiple?: boolean
  onFile: (file: File | undefined) => void
  onChoose: () => void
  chooseLabel?: string
}

/** The two ways to fill an image field: upload a new file, or reuse one from the Media Library. */
export function MediaSourceActions({ uploadLabel, accept, disabled = false, multiple = false, onFile, onChoose, chooseLabel = 'Choose from Media Library' }: Props) {
  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    onFile(file)
  }
  return (
    <div className="media-source">
      <label className="button button--outline media-source__upload">
        {uploadLabel}
        <input type="file" accept={accept} multiple={multiple} disabled={disabled} onChange={onChange} />
      </label>
      <button type="button" className="button button--outline" disabled={disabled} onClick={onChoose}>{chooseLabel}</button>
    </div>
  )
}
