import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const modal = readFileSync('src/components/ConfirmationModal.tsx', 'utf8')
const access = readFileSync('src/pages/BillingAccessManagementPage.tsx', 'utf8')
const billing = readFileSync('src/components/InternalBillingPanel.tsx', 'utf8')
const styles = readFileSync('src/App.css', 'utf8')

test('generic confirmation modal is built on the shared dialog and keeps its safety rules', () => {
  // Focus trap, focus restore, Escape and the backdrop come from the shared dialog behavior (tests/popupUx.test.ts drives it in a browser).
  assert.match(modal, /<ModalFrame/)
  assert.match(modal, /role="alertdialog"/)
  assert.match(modal, /if \(isConfirming\) return/)
  assert.match(modal, /busy=\{isConfirming\}/)
  assert.match(modal, /role="alert"/)
  // The backdrop never answers a destructive or security-sensitive question, or one that is already working.
  assert.match(modal, /dismissOnBackdrop=\{!destructive && !sensitive && !isConfirming\}/)
  assert.doesNotMatch(modal, /showModal|has-dialog|getBoundingClientRect/)
})

test('access revocations use the Portal modal and preserve existing API actions', () => {
  assert.doesNotMatch(access, /window\.confirm|\bconfirm\s*\(/)
  assert.match(access, /<ConfirmationModal/)
  assert.match(access, /action: 'revoke'/)
  assert.match(access, /'revoke_client'/)
  assert.match(access, /Remove Access/)
})

test('billing finalization and invoice issuance use the same modal', () => {
  assert.doesNotMatch(billing, /window\.confirm|\bconfirm\s*\(/)
  assert.match(billing, /<ConfirmationModal/)
  assert.match(billing, /finalize_month_end_billing/)
  assert.match(billing, /issue_billing_invoice/)
})

test('modal is centered, keeps its header and actions in view, and stacks actions on phones', () => {
  const shared = readFileSync('src/styles/modal.css', 'utf8')
  assert.match(shared, /\.portal-modal::backdrop/)
  assert.match(shared, /\.portal-modal--sm \{ --modal-width: 480px; \}/)
  assert.match(shared, /\.portal-modal--sm \.portal-modal__footer \{ grid-template-columns: 1fr; \}/)
  assert.doesNotMatch(styles, /\.confirmation-dialog::backdrop/)
})
