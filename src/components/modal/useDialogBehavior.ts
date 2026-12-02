import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import { focusableWithin, isOutsideBox, lockPageScroll, trapTarget } from './modalBehavior'

type Options = {
  dialogRef: RefObject<HTMLDialogElement | null>
  /** Called for Escape, the X, and a backdrop click. The caller decides whether that closes, asks first, or is ignored. */
  onRequestClose: () => void
  /** Standard popups close on a backdrop click. Destructive and security dialogs turn this off. */
  dismissOnBackdrop?: boolean
  initialFocusRef?: RefObject<HTMLElement | null>
  /** Element that gets focus back when the dialog closes. Defaults to whatever had focus when it opened. */
  returnFocusRef?: RefObject<HTMLElement | null>
}

/**
 * Opens a native modal <dialog> on mount and gives it the one Portal standard: Escape and backdrop requests,
 * a Tab loop, a page scroll lock, and focus restored to the trigger on unmount.
 * Spread the returned handlers on the <dialog>.
 */
export function useDialogBehavior({ dialogRef, onRequestClose, dismissOnBackdrop = true, initialFocusRef, returnFocusRef }: Options) {
  const latest = useRef({ onRequestClose, dismissOnBackdrop })
  const pressedOnBackdrop = useRef(false)
  useEffect(() => { latest.current = { onRequestClose, dismissOnBackdrop } })

  useLayoutEffect(() => {
    const element = dialogRef.current
    if (!element) return
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // Read when the dialog closes, not now: the caller's ref may be filled in between.
    const explicitReturn = () => returnFocusRef?.current
    if (!element.open) element.showModal()
    const unlock = lockPageScroll()
    const focusTarget = initialFocusRef?.current ?? focusableWithin(element).find((item) => !item.hasAttribute('data-modal-close')) ?? element
    focusTarget.focus({ preventScroll: true })
    return () => {
      unlock()
      if (element.open) element.close()
      // Deferred one microtask: a dialog that was open on top of this one (a "discard?" question) closes in the same
      // commit, and while it is still open the page behind it is inert and refuses focus.
      queueMicrotask(() => {
        const explicit = explicitReturn()
        const target = explicit?.isConnected ? explicit : trigger?.isConnected ? trigger : null
        // A trigger inside another dialog that has just closed is not a place to leave focus: that dialog's own trigger gets it.
        const owner = target?.closest('dialog')
        if (owner && !owner.open) return
        target?.focus({ preventScroll: true })
      })
    }
  // The dialog opens once per mount. Focus targets are read at that moment.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onCancel = useCallback((event: { preventDefault: () => void }) => {
    // Escape: never let the browser close it behind our back, so a dirty or busy dialog can answer first.
    event.preventDefault()
    latest.current.onRequestClose()
  }, [])

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDialogElement>) => {
    const element = dialogRef.current
    // Events from a dialog opened on top of this one (a portal child) bubble through React. They are not ours.
    if (event.key !== 'Tab' || !element || !element.contains(event.target as Node)) return
    const target = trapTarget(focusableWithin(element), document.activeElement, event.shiftKey, element)
    if (target) {
      event.preventDefault()
      target.focus({ preventScroll: true })
    }
  }, [dialogRef])

  // A backdrop click is a press AND a release outside the box, so dragging a text selection out of the dialog never closes it.
  const onPointerDown = useCallback((event: PointerEvent<HTMLDialogElement>) => {
    pressedOnBackdrop.current = event.target === event.currentTarget && isOutsideBox(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
  }, [])
  const onClick = useCallback((event: MouseEvent<HTMLDialogElement>) => {
    const pressed = pressedOnBackdrop.current
    pressedOnBackdrop.current = false
    if (!pressed || event.target !== event.currentTarget || !latest.current.dismissOnBackdrop) return
    if (isOutsideBox(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)) latest.current.onRequestClose()
  }, [])

  return { onCancel, onKeyDown, onPointerDown, onClick }
}
