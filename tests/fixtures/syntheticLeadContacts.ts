// Synthetic TEST ONLY leads for the grouped Leads views. No real customers or dealers.
import type { Lead } from '../../src/types/lead.ts'

export const dealerA = '22222222-2222-4222-8222-222222222222'
export const dealerB = '33333333-3333-4333-8333-333333333333'

export const syntheticDealers = [
  { id: dealerA, company_name: 'Northwind Doors (TEST)', slug: 'northwind-doors' },
  { id: dealerB, company_name: 'Prairie Sample Windows (TEST)', slug: 'prairie-sample' },
]

let sequence = 0
function id() {
  sequence += 1
  return `aaaaaaaa-0000-4000-8000-${String(sequence).padStart(12, '0')}`
}

function configuration(type: 'single' | 'french', style: string, styleImage: string, finish: string, finishImage: string, glass: string, swing: string) {
  return {
    schemaVersion: 2,
    configuration: {
      doorConfigurationType: type,
      doorLine: 'Fiberglass',
      style: { name: style, code: style.toUpperCase().replace(/\W/g, ''), image: styleImage },
      finish: { name: finish, image: finishImage },
      doorFinishType: 'stain',
      mainDoorGlass: { name: glass, thumbnailPath: `/assets/glass/thumbnails/${glass}.webp`, glassCoating: 'Low-E' },
      doorSwing: { name: swing, image: `/assets/door-swing/${swing.toLowerCase()}.webp` },
      hardware: { manufacturer: 'Schlage', style: 'Century', finish: 'Matte Black' },
      jambType: 'standard',
      ...(type === 'french' ? { doubleDoorLockPrep: 'DDLLBO' } : {}),
    },
  }
}

function lead(overrides: Partial<Lead> & Pick<Lead, 'first_name' | 'last_name' | 'email' | 'created_at'>): Lead {
  const leadId = overrides.id ?? id()
  return {
    id: leadId,
    submission_id: `sub-${leadId.slice(-6)}`,
    dealer_id: dealerA,
    phone: null,
    address: '10 Example Street',
    city: 'Sample City',
    state: 'IN',
    zip: '46201',
    preferred_contact_method: 'email',
    project_timeline: 'Within 3 months',
    comments: null,
    status: 'new',
    source: 'door-builder',
    visualizer_url: null,
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    utm_content: null,
    door_configuration: null,
    updated_at: overrides.created_at,
    ...overrides,
  }
}

export const alexLatestId = 'aaaaaaaa-1111-4000-8000-000000000003'

export const syntheticLeads: Lead[] = [
  // One contact, three submissions, the email typed three different ways.
  lead({ id: 'aaaaaaaa-1111-4000-8000-000000000001', first_name: 'Alex', last_name: 'Sample', email: 'alex.sample@northwind.example', phone: '(555) 010-0101', created_at: '2026-11-02T15:10:00.000Z', comments: 'First idea: single door, dark stain.', door_configuration: configuration('single', 'Craftsman 3 Lite', '/assets/doors/3LT.png', 'Black Cherry', '/assets/finishes/stain/black-cherry.webp', 'Ashbury', 'LHI') }),
  lead({ id: 'aaaaaaaa-1111-4000-8000-000000000002', first_name: 'Alex', last_name: 'Sample', email: 'Alex.Sample@Northwind.example ', phone: '555-010-0101', created_at: '2026-11-12T18:30:00.000Z', status: 'contacted', comments: 'Second version with a wider opening.', door_configuration: configuration('french', 'Two Panel', '/assets/doors/2PHD.webp', 'Autumn Moss', '/assets/finishes/stain/autumn-moss.webp', 'Baroque', 'RHI') }),
  lead({ id: alexLatestId, first_name: 'Alex', last_name: 'Sample', email: 'ALEX.SAMPLE@NORTHWIND.EXAMPLE', phone: '555-010-0101', created_at: '2026-11-28T14:05:00.000Z', comments: 'Final pick, please call after 5pm.', visualizer_url: 'https://www.hgidoorbuilder.com/northwind-doors?config=sample-3', door_configuration: configuration('single', 'Five Lite', '/assets/doors/5LT.png', 'Cinnamon', '/assets/finishes/stain/cinnamon.webp', 'Bay Point', 'LHO') }),
  // One submission.
  lead({ first_name: 'Blair', last_name: 'Single', email: 'blair.single@sample.example', phone: '555-010-0120', created_at: '2026-11-20T16:00:00.000Z', status: 'quoted', door_configuration: configuration('single', 'Three Step', '/assets/doors/3STEP.png', 'Auburn', '/assets/finishes/stain/auburn.webp', 'Berkley', 'RHO') }),
  // No email, same phone and same name: one contact.
  lead({ first_name: 'Casey', last_name: 'NoEmail', email: '', phone: '555-010-0130', created_at: '2026-11-15T13:00:00.000Z' }),
  lead({ first_name: 'casey', last_name: 'noemail', email: '  ', phone: '+1 (555) 010-0130', created_at: '2026-11-25T13:00:00.000Z', status: 'contacted' }),
  // No email, same phone but a different name: a separate contact.
  lead({ first_name: 'Drew', last_name: 'Other', email: '', phone: '555-010-0130', created_at: '2026-11-18T13:00:00.000Z' }),
  // No email and no phone: always its own contact.
  lead({ first_name: 'Eli', last_name: 'Unknown', email: '', phone: null, created_at: '2026-11-10T13:00:00.000Z' }),
  lead({ first_name: 'Eli', last_name: 'Unknown', email: '', phone: null, created_at: '2026-11-11T13:00:00.000Z' }),
  // The same email at another dealership: never grouped with the Northwind contact.
  lead({ dealer_id: dealerB, first_name: 'Alex', last_name: 'Sample', email: 'alex.sample@northwind.example', phone: '555-010-0101', created_at: '2026-11-26T12:00:00.000Z', door_configuration: configuration('single', 'Two Panel', '/assets/doors/2PHD.webp', 'Auburn', '/assets/finishes/stain/auburn.webp', 'Blanca', 'LHI') }),
  lead({ dealer_id: dealerB, first_name: 'Alex', last_name: 'Sample', email: 'alex.sample@northwind.example', phone: '555-010-0101', created_at: '2026-11-27T12:00:00.000Z', status: 'sold' }),
  lead({ dealer_id: dealerB, first_name: 'Frankie', last_name: 'Prairie', email: 'frankie@prairie.example', phone: '555-010-0150', created_at: '2026-11-22T12:00:00.000Z' }),
  // Sent straight to HGI (no dealer).
  lead({ dealer_id: null, first_name: 'Gale', last_name: 'Direct', email: 'gale.direct@sample.example', phone: '555-010-0160', created_at: '2026-11-21T12:00:00.000Z' }),
  lead({ dealer_id: null, first_name: 'Gale', last_name: 'Direct', email: 'Gale.Direct@sample.example', phone: '555-010-0160', created_at: '2026-11-24T12:00:00.000Z' }),
  // Older one-submission contacts so the dealer list has a second page.
  ...Array.from({ length: 24 }, (_, index) => lead({
    first_name: 'Sample',
    last_name: `Contact ${String(index + 1).padStart(2, '0')}`,
    email: `sample.contact${index + 1}@sample.example`,
    phone: `555-011-${String(index).padStart(4, '0')}`,
    created_at: new Date(Date.UTC(2026, 9, 8 + index, 15)).toISOString(),
  })),
]

// Many synthetic TEST ONLY leads for the "no silent truncation" tests. Every 7 leads share
// one created_at (to exercise the id tie-break), and every email repeats 3 times so some
// contacts have several submissions. Ids are deterministic and sort after the main fixture.
export function bulkSyntheticLeads(count: number, dealerId: string | null, prefix = 'bbbbbbbb', newest = '2026-10-31T12:00:00.000Z'): Lead[] {
  const start = Date.parse(newest)
  return Array.from({ length: count }, (_, index) => {
    const created = new Date(start - Math.floor(index / 7) * 60 * 60 * 1000).toISOString()
    const person = Math.floor(index / 3)
    return lead({
      id: `${prefix}-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      dealer_id: dealerId,
      first_name: `Bulk${person}`,
      last_name: 'Sample',
      email: `bulk${person}@${prefix}.example`,
      created_at: created,
      status: index % 5 === 0 ? 'contacted' : 'new',
    })
  })
}
