// Contract for the JSON body Door Builder posts to a dealer's Zapier catch hook.
// Source of truth: Door-Builder-HGI-Assets branch `visualizer` (production,
// www.hgidoorbuilder.com), commit b90b453d60e49dd1e25d78ec6cbd62bb86eee7db.
//
// api/submit-door-builder.ts allowlists SUBMISSION_FIELDS and sends that flat
// object to the dealer webhook. Every value is a string. Missing answers are
// empty strings, never null. submissionId and the door-configuration snapshot
// are stored on the Supabase lead and are not included in this body.
//
// Door strings below are the live builder output for the catalog French F764
// sample in scripts/verifySampleLeadParity.ts. Cross-repo sharing is not
// practical, so tests/fixtures/doorBuilderZapierContract.json freezes the key
// set, types, and those door strings.

export const DOOR_BUILDER_ZAPIER_FIELDS = [
  'submitted_at',
  'first_name',
  'last_name',
  'full_name',
  'email',
  'phone',
  'postal_code',
  'notes',
  'door_configuration',
  'door_line',
  'door_style',
  'sidelite_placement',
  'sidelite_slab',
  'sidelite_glass',
  'main_door_glass',
  'door_finish_type',
  'door_finish_color',
  'jamb_type',
  'jamb_finish_type',
  'jamb_finish_color',
  'hardware',
  'lock_setup',
  'door_swing',
  'hinge_option',
  'lead_source',
  'dealer_name',
  'dealer_slug',
  'working_with_dealer',
  'working_dealer_name',
] as const

export type DoorBuilderZapierField = typeof DOOR_BUILDER_ZAPIER_FIELDS[number]

export const SAMPLE_DOOR_FIELDS = {
  door_configuration: 'French Door',
  door_line: 'Paintable and Stainable Steel',
  door_style: 'F764 - FULL TWIN LITE',
  sidelite_placement: 'Sidelites on Both Sides',
  sidelite_slab: 'FSL - Full Sidelite',
  sidelite_glass: 'Clear Glass',
  main_door_glass: 'Clear Glass',
  door_finish_type: 'Paint',
  door_finish_color: 'White',
  jamb_type: 'Timber',
  jamb_finish_type: 'Paint',
  jamb_finish_color: 'White',
  hardware: 'Schlage Century Handleset - Matte Black',
  lock_setup: 'Lock on Main Door Only',
  door_swing: 'Both slabs operable',
  hinge_option: 'Not applicable',
} as const

export const DEFAULT_SAMPLE_CONTACT = {
  fullName: 'Alex Sample',
  firstName: 'Alex',
  lastName: 'Sample',
  email: 'sample.lead@example.com',
  phone: '555-010-0142',
  postalCode: '44101',
}

export const SAMPLE_LEAD_NOTE = 'TEST LEAD — NOT A REAL CUSTOMER'

export const SAMPLE_SUBMITTED_AT_PREVIEW = 'Set when the test is sent'

/** Shown when Zapier accepts the connection test. An extra `test` key is safe for existing Zaps. */
export const ZAPIER_TEST_ACCEPTED_NOTE = 'Zapier accepted the test. This does not confirm that later steps like Google Sheets or Personify succeeded; check your Zap history.'

export type SampleContact = {
  fullName: string
  firstName: string
  lastName: string
  email: string
  phone: string
  postalCode: string
  note: string
}

export type SampleZapierLead = Record<DoorBuilderZapierField, string> & { test: true }

const PHONE_PATTERN = /^[+]?[\d\s().-]{7,20}$/
const POSTAL_PATTERN = /^\d{5}(-\d{4})?$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function requiredText(value: unknown, label: string, max: number) {
  if (typeof value !== 'string') throw new Error(`${label} is required.`)
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > max) throw new Error(`${label} is required.`)
  return trimmed
}

// Door Builder production (visualizer, www.hgidoorbuilder.com),
// api/submit-door-builder.ts leadAttribution, lines 109-120:
// no dealer -> HGI; americas-best-windows-and-doors -> AB; wdm -> WDM;
// every other slug, including uhr, -> `${slug}-door-builder-lead`.
// UHR has its own real-delivery address in that file (line 150) and still uses
// the slug pattern for lead_source. The public HGI site is not a Portal dealer,
// so Test Connection never sends lead_source HGI.
export function doorBuilderLeadSource(slug: string): string {
  if (slug === 'americas-best-windows-and-doors') return 'AB'
  if (slug === 'wdm') return 'WDM'
  return `${slug}-door-builder-lead`
}

export function sampleContactFromInput(input: unknown): SampleContact {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}
  const fullName = requiredText(source.fullName ?? DEFAULT_SAMPLE_CONTACT.fullName, 'Full name', 80)
  const firstName = requiredText(source.firstName ?? DEFAULT_SAMPLE_CONTACT.firstName, 'First name', 40)
  const lastName = requiredText(source.lastName ?? DEFAULT_SAMPLE_CONTACT.lastName, 'Last name', 40)
  const email = requiredText(source.email ?? DEFAULT_SAMPLE_CONTACT.email, 'Email', 120)
  const phone = requiredText(source.phone ?? DEFAULT_SAMPLE_CONTACT.phone, 'Phone', 20)
  const postalCode = requiredText(source.postalCode ?? DEFAULT_SAMPLE_CONTACT.postalCode, 'Postal code', 10)
  const note = typeof source.note === 'string' ? source.note.trim().slice(0, 200) : ''
  if (!EMAIL_PATTERN.test(email)) throw new Error('Enter an email address for the sample lead.')
  if (!PHONE_PATTERN.test(phone)) throw new Error('Enter a sample phone number.')
  if (!POSTAL_PATTERN.test(postalCode)) throw new Error('Enter a 5-digit sample postal code.')
  return { fullName, firstName, lastName, email, phone, postalCode, note }
}

function dealerNote(notes: string, dealerName: string) {
  const line = `Working with a dealer: Yes — Dealer: ${dealerName}`
  const kept = notes.split('\n').filter((entry) => !entry.startsWith('Working with a dealer:')).join('\n').trim()
  return kept ? `${kept}\n${line}` : line
}

/** Flat dealer-webhook body, plus `test: true`. Real submissions do not send `test`; Zapier ignores unknown keys. */
export function buildSampleZapierLead(input: {
  contact: SampleContact
  dealer: { slug: string; companyName: string; leadSource: string }
  submittedAt: string
}): SampleZapierLead {
  const extra = input.contact.note.replace(/^TEST LEAD — NOT A REAL CUSTOMER\s*/, '').trim()
  const dealerName = input.dealer.companyName.replace(/\s+/g, ' ').trim()
  const notes = dealerNote(extra ? `${SAMPLE_LEAD_NOTE} ${extra}` : SAMPLE_LEAD_NOTE, dealerName)
  const payload: SampleZapierLead = {
    test: true,
    submitted_at: input.submittedAt,
    first_name: input.contact.firstName,
    last_name: input.contact.lastName,
    full_name: input.contact.fullName,
    email: input.contact.email,
    phone: input.contact.phone,
    postal_code: input.contact.postalCode,
    notes,
    ...SAMPLE_DOOR_FIELDS,
    lead_source: input.dealer.leadSource,
    dealer_name: input.dealer.companyName,
    dealer_slug: input.dealer.slug,
    working_with_dealer: 'yes',
    working_dealer_name: dealerName,
  }
  return payload
}
