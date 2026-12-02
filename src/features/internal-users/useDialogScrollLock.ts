import { useEffect } from 'react'

/**
 * Keeps the page from scrolling behind a dialog. Several dialogs here hand over to each other
 * (details, then a confirmation), and the browser reports each one closing a moment late,
 * so the lock follows which dialogs are actually open instead of counting open and close events.
 */
export function useDialogScrollLock() {
  useEffect(() => {
    const sync = () => {
      const shouldLock = Boolean(document.querySelector('dialog[open]'))
      if (shouldLock !== document.body.classList.contains('has-dialog')) document.body.classList.toggle('has-dialog', shouldLock)
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])
}
