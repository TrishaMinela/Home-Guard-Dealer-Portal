export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info'

const LEAD_TONES: Record<string, BadgeTone> = {
  new: 'brand',
  contacted: 'info',
  qualified: 'success',
  quoted: 'warning',
  'appointment scheduled': 'warning',
  sold: 'success',
  closed: 'neutral',
  lost: 'danger',
}

/** Badge color for a lead status. Display only. */
export function leadStatusTone(status: string): BadgeTone {
  return LEAD_TONES[status.trim().toLowerCase().replaceAll('_', ' ')] ?? 'neutral'
}

export function formatStatusLabel(status: string) {
  return status.trim().toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}
