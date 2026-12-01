import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// The webhook card's history button names what it shows (delivery attempts, not leads),
// and still jumps to the same section.
test('the webhook history button says View Delivery History and keeps its link', () => {
  const source = readFileSync('src/components/DoorBuilderLeadWebhook.tsx', 'utf8')
  assert.match(source, /<a className="button button--outline" href="#door-builder-webhook-history">View Delivery History<\/a>/)
  assert.doesNotMatch(source, /View Recent Leads/)
  assert.match(source, /id="door-builder-webhook-history"/)
})
