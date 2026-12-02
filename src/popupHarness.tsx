// Dev-only page (#popup-harness) used by tests/popupUx.test.ts and the popup screenshots.
// Every dialog here is the real Portal component with synthetic TEST ONLY content. Nothing is saved anywhere.
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { ConfirmationModal } from './components/ConfirmationModal'
import { DealerPasswordModal } from './components/DealerPasswordModal'
import { LeadContactHistory } from './components/LeadContactHistory'
import { LogoBackgroundDialog } from './components/LogoBackgroundDialog'
import { Modal } from './components/Modal'
import { InternalUserDetailDialog } from './features/internal-users/InternalUserDetailDialog'
import { InviteInternalUserModal } from './features/internal-users/InviteInternalUserModal'
import type { InternalUser } from './features/internal-users/internalUsersApi'
import type { Lead } from './types/lead'
import { groupLeadsByContact } from './utils/leadContacts'
import './App.css'

const swatch = (fill: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" fill="${fill}"/><text x="120" y="68" font-size="28" text-anchor="middle" fill="#fff" font-family="Arial">SAMPLE</text></svg>`)}`

const lead = (id: string, createdAt: string): Lead => ({
  id, submission_id: `sub-${id}`, dealer_id: 'dealer-test', first_name: 'Alex', last_name: 'Sample', email: 'alex@sample.example', phone: '555-0100',
  address: null, city: 'Springfield', state: 'IN', zip: '46000', preferred_contact_method: 'email', project_timeline: 'Within 3 months', status: 'new',
  source: 'door-builder', comments: 'Synthetic test lead.', visualizer_url: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null,
  door_configuration: null, created_at: createdAt, updated_at: createdAt,
})
const internalUser: InternalUser = {
  email: 'rep@sample.example', name: 'Sample Representative (TEST ONLY)', role: 'hgi_representative', status: 'active',
  invitedAt: '2026-11-01T15:00:00Z', createdAt: '2026-11-01T15:00:00Z', lastActiveAt: '2026-11-20T15:00:00Z', isSelf: false,
}
const contact = groupLeadsByContact([lead('1', '2026-11-01T15:00:00Z'), lead('2', '2026-11-20T15:00:00Z')])[0]

type Which = null | 'standard' | 'confirm' | 'destructive' | 'sensitive' | 'password' | 'background' | 'history' | 'invite' | 'internal-user'

export function PopupHarness() {
  const [which, setWhich] = useState<Which>(null)
  const [note, setNote] = useState('')
  const [log, setLog] = useState<string[]>([])
  const params = new URLSearchParams(window.location.search)
  const long = params.get('long') === '1'
  const [saved, setSaved] = useState('')
  const note_ = (text: string) => setLog((current) => [...current, text])
  const close = () => setWhich(null)
  const open = (next: Which) => () => setWhich(next)

  return (
    <MemoryRouter>
      <main className="page-content" style={{ padding: 24, minHeight: '180vh' }}>
        <h1>Popup harness</h1>
        <p>Synthetic TEST ONLY content.</p>
        <div className="page-actions" style={{ flexWrap: 'wrap' }}>
          <button className="button button--outline" onClick={open('standard')}>Open editing popup</button>
          <button className="button button--outline" onClick={open('confirm')}>Open confirmation</button>
          <button className="button button--outline" onClick={open('destructive')}>Open destructive confirmation</button>
          <button className="button button--outline" onClick={open('sensitive')}>Open security confirmation</button>
          <button className="button button--outline" onClick={open('password')}>Open password dialog</button>
          <button className="button button--outline" onClick={open('background')}>Open background preview</button>
          <button className="button button--outline" onClick={open('history')}>Open contact history</button>
          <button className="button button--outline" onClick={open('invite')}>Open internal invite</button>
          <button className="button button--outline" onClick={open('internal-user')}>Open internal user</button>
        </div>
        <p data-testid="log">{log.join(' | ')}</p>
        <p data-testid="saved">{saved}</p>

        <Modal
          open={which === 'standard'}
          title="Edit note"
          description="Changes are kept only when you press Save."
          size="md"
          dirty={note !== saved}
          onClose={() => { setNote(saved); note_('closed-standard'); close() }}
          footer={<>
            <button className="button button--outline" type="button" onClick={() => { setNote(saved); close() }}>Cancel</button>
            <button className="button button--primary" type="button" onClick={() => { setSaved(note); note_('saved'); close() }}>Save</button>
          </>}
        >
          <label className="dealer-password-field"><span>Note</span><textarea rows={4} value={note} onChange={(event) => setNote(event.target.value)} /></label>
          {long ? Array.from({ length: 40 }, (_, index) => <p key={index}>Line {index + 1} of long content that makes the popup scroll inside itself.</p>) : null}
        </Modal>

        <ConfirmationModal open={which === 'confirm'} title="Send sample lead?" message="This sample is not saved as a Portal lead." confirmLabel="Send Sample Lead" onCancel={() => { note_('cancelled-confirm'); close() }} onConfirm={() => { note_('confirmed'); close() }} />
        <ConfirmationModal open={which === 'destructive'} title="Remove dealer access?" message="This user will lose access to this dealer." target="person@sample.example" confirmLabel="Remove Access" destructive onCancel={() => { note_('cancelled-destructive'); close() }} onConfirm={() => { note_('removed'); close() }} />
        <ConfirmationModal open={which === 'sensitive'} title="Change dealer user password?" message="This replaces the user’s current Portal password." target="person@sample.example" confirmLabel="Continue" sensitive onCancel={() => { note_('cancelled-sensitive'); close() }} onConfirm={() => { note_('continued'); close() }} />
        {which === 'password' ? <DealerPasswordModal open email="person@sample.example" isSaving={false} error="" onCancel={() => { note_('cancelled-password'); close() }} onSubmit={() => { note_('password-submitted'); close() }} /> : null}
        {which === 'background' ? <LogoBackgroundDialog originalUrl={swatch('#0f6e6e')} removedUrl={swatch('#3b82a0')} reason="The logo had a flat white background." onAccept={() => { note_('accepted'); close() }} onKeep={() => { note_('kept'); close() }} onCancel={() => { note_('cancelled-background'); close() }} /> : null}
        {which === 'history' && contact ? <LeadContactHistory contact={contact} dealerNameFor={() => 'Sample Doors (TEST ONLY)'} showDealer={false} onClose={() => { note_('closed-history'); close() }} /> : null}
        {/* Internal User Management (Super Admin): nothing is sent; the buttons only write to the log. */}
        <InviteInternalUserModal open={which === 'invite'} isSending={false} error="" onClose={() => { note_('closed-invite'); close() }} onSend={(email, role) => { note_(`invite-${role}-${email}`); close() }} />
        <InternalUserDetailDialog
          user={which === 'internal-user' ? internalUser : null}
          canChange
          isBusy={false}
          onClose={() => { note_('closed-internal-user'); close() }}
          onChangeRole={(_, role) => note_(`role-${role}`)}
          onDisable={() => note_('disable')}
          onReactivate={() => note_('reactivate')}
          onRevoke={() => note_('revoke')}
          onCancelInvite={() => note_('cancel-invite')}
          onResend={() => note_('resend')}
        />
      </main>
    </MemoryRouter>
  )
}
