// Behavior shared by every Portal dialog. Pure helpers live here so they can be tested without a browser.

/** Elements a keyboard user can reach with Tab inside a dialog. */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function focusableWithin(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((element) => !element.closest('[inert], [hidden]') && element.getClientRects().length > 0)
}

/**
 * Where Tab should go next so focus cycles inside the dialog. Returns null when the browser's own move stays inside.
 * `active` may be an element outside the Tab order (a heading that took focus), so position is judged by document order.
 */
export function trapTarget(items: readonly HTMLElement[], active: Element | null, shift: boolean, container: HTMLElement): HTMLElement | null {
  if (items.length === 0) return container
  const first = items[0]
  const last = items[items.length - 1]
  if (!active || !container.contains(active) || active === container) return shift ? last : first
  const before = (item: HTMLElement) => item !== active && Boolean(item.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING)
  const after = (item: HTMLElement) => item !== active && Boolean(item.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_PRECEDING)
  if (shift) return items.some(before) ? null : last
  return items.some(after) ? null : first
}

type Box = { left: number; right: number; top: number; bottom: number }

/** True when a pointer position lies outside the dialog box, which means it hit the dimmed backdrop. */
export function isOutsideBox(box: Box, x: number, y: number) {
  return x < box.left || x > box.right || y < box.top || y > box.bottom
}

// Several dialogs can be open at once (a confirmation over a form), so the scroll lock counts its owners.
let locks = 0
export function lockPageScroll() {
  locks += 1
  document.body.classList.add('has-dialog')
  let released = false
  return () => {
    if (released) return
    released = true
    locks = Math.max(0, locks - 1)
    if (locks === 0) document.body.classList.remove('has-dialog')
  }
}
