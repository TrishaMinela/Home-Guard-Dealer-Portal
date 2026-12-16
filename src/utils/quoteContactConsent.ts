/** The quote checkbox is about this door configuration. It is not marketing permission. */
export type QuoteContactConsent = boolean | null | undefined

export function quoteContactConsentLabel(value: QuoteContactConsent) {
  if (value === true) return 'Checked'
  if (value === false) return 'Unchecked'
  return 'Not captured'
}
