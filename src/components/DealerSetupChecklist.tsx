import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { dealerSetupChecklist, dealerSetupDestination, type DealerSetupSource, type SetupDestination, type SetupStatus } from '../features/dealer-setup/checklist'
import {
  checklistBoxChecked,
  createSupabaseChecklistClient,
  isManualChecklistItem,
  restoreCheck,
  type ChecklistQuery,
  type SharedCheck,
} from '../features/dealer-setup/onboardingChecklist'
import { supabase } from '../lib/supabase'
import { scrollToDealerDetailTarget } from './dealerDetailSections'
import { DealerCardIcon, DealerOutlineIcon } from './DealerOutlineIcon'

const labels: Record<SetupStatus, string> = {
  ready: 'Found on the dealer',
  'needs-info': 'Still needed',
  confirm: 'Confirm manually',
}

function revealTarget(destination: SetupDestination) {
  const target = document.getElementById(destination.anchorId) ?? (destination.fallbackAnchorId ? document.getElementById(destination.fallbackAnchorId) : null)
  if (!target) return
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  window.dispatchEvent(new CustomEvent('dealer-detail-section', { detail: { sectionId: destination.sectionId } }))
  scrollToDealerDetailTarget(target)
  target.classList.remove('dealer-setup-target')
  void target.offsetWidth
  target.classList.add('dealer-setup-target')
  window.setTimeout(() => target.classList.remove('dealer-setup-target'), 1800)
  target.focus({ preventScroll: true })
  const hash = `#${target.id}`
  if (window.location.hash !== hash) window.history.pushState(null, '', hash)
}

function destinationHref(destination: SetupDestination, dealerId?: string) {
  if (!dealerId) return `#${destination.anchorId}`
  if (destination.studioSection) return `/admin/dealers/${dealerId}/branding?section=${destination.studioSection}`
  if (destination.editFocusId) return `/admin/dealers/${dealerId}/company/edit#${destination.editFocusId}`
  const paths: Record<string, string> = {
    company: 'company',
    'dealer-users': 'access',
    'branding-studio': 'branding',
    'marketing-tools': 'marketing',
    'crm-integrations': 'crm',
  }
  const path = paths[destination.sectionId]
  return path ? `/admin/dealers/${dealerId}/${path}` : `#${destination.anchorId}`
}

export function DealerSetupChecklist({ dealer, dealerId }: { dealer: DealerSetupSource; dealerId?: string }) {
  const items = dealerSetupChecklist(dealer)
  const client = useMemo(() => createSupabaseChecklistClient(supabase as unknown as ChecklistQuery), [])
  const [checks, setChecks] = useState<Record<string, SharedCheck>>({})
  const [phase, setPhase] = useState<'loading' | 'ready' | 'unavailable' | 'load-failed'>('loading')
  const [savingKeys, setSavingKeys] = useState<string[]>([])
  const saving = savingKeys.length > 0
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'error' | 'status'>('status')
  const saveCount = useRef(0)

  useEffect(() => {
    const id = dealerId
    if (!id) {
      setPhase('ready')
      setChecks({})
      return
    }
    let current = true
    setPhase('loading')
    setMessage('')
    void client.load(id).then((result) => {
      if (!current) return
      if (result.kind === 'ready') {
        setChecks(result.checks)
        setPhase('ready')
        return
      }
      setChecks({})
      setPhase(result.kind === 'unavailable' ? 'unavailable' : 'load-failed')
      setMessageTone(result.kind === 'unavailable' ? 'status' : 'error')
      setMessage(result.kind === 'unavailable'
        ? 'Shared checklist is not turned on yet. Checks from the dealer record still show. Manual checks cannot be saved until Home Guard enables them.'
        : result.message)
    })
    return () => { current = false }
  }, [client, dealerId])

  useEffect(() => {
    if (!dealerId || phase !== 'ready') return
    const id: string = dealerId
    function refresh() {
      if (saving) return
      const savesBefore = saveCount.current
      void client.load(id).then((result) => {
        // Skip a refresh that started before a newer click, so it cannot hide that click.
        if (result.kind === 'ready' && saveCount.current === savesBefore) setChecks(result.checks)
      })
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [client, dealerId, phase, saving])

  // A tick shows straight away but takes a moment to reach the database. While it is on its
  // way, ask the browser to confirm before a refresh or close so the save is not cancelled.
  useEffect(() => {
    if (!saving) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saving])

  async function toggleManual(itemId: string, title: string, completed: boolean) {
    if (!dealerId || phase !== 'ready' || savingKeys.includes(itemId)) return
    saveCount.current += 1
    const previous = checks[itemId]
    setChecks((current) => ({ ...current, [itemId]: { completed: !completed, version: previous?.version ?? 0 } }))
    setSavingKeys((current) => [...current, itemId])
    setMessage('')
    const result = await client.save({
      dealerId,
      itemKey: itemId,
      completed: !completed,
      expectedVersion: previous?.version ?? 0,
    })
    setSavingKeys((current) => current.filter((key) => key !== itemId))
    if (result.kind === 'saved') {
      setChecks((current) => ({ ...current, [itemId]: result.check }))
      return
    }
    if (result.kind === 'conflict') {
      setChecks((current) => ({ ...current, [itemId]: result.check }))
      setMessageTone('status')
      setMessage(`${title}: Another Home Guard admin just saved this check. The latest choice is shown.`)
      return
    }
    setChecks((current) => restoreCheck(current, itemId, previous))
    if (result.kind === 'unavailable') {
      setPhase('unavailable')
      setMessageTone('status')
      setMessage('Shared checklist is not turned on yet. Checks from the dealer record still show. Manual checks cannot be saved until Home Guard enables them.')
      return
    }
    setMessageTone('error')
    setMessage(`${title}: ${result.message}`)
  }

  const completeCount = items.filter((item) => checklistBoxChecked(item.status, checks[item.id], isManualChecklistItem(item.id))).length
  const rows = Math.ceil(items.length / 2)
  const progress = items.length === 0 ? 0 : Math.round((completeCount / items.length) * 100)

  function openDestination(event: MouseEvent<HTMLAnchorElement>, destination: SetupDestination) {
    if (dealerId) return
    event.preventDefault()
    revealTarget(destination)
  }

  return (
    <section className="content-card dealer-setup dealer-setup-anchor" id="setup-checklist" tabIndex={-1} aria-labelledby="dealer-setup-title">
      <header className="dealer-section-header dealer-setup__header">
        <DealerCardIcon name="clipboard" />
        <div className="dealer-section-header__copy">
          <h2 id="dealer-setup-title">Setup Checklist</h2>
          <p>Complete the key configuration steps to finish setting up this dealer.</p>
          <p className="dealer-setup__note">Items marked “Found on the dealer” come from information already saved. Items marked “Confirm manually” are not completed by this page. Opening a row does not mark it complete.</p>
          {phase === 'loading' ? <p className="dealer-setup__note" role="status">Loading shared checks…</p> : null}
          {saving ? <p className="dealer-setup__note" role="status">Saving…</p> : null}
          {message ? <p className="dealer-setup__note" role={messageTone === 'error' ? 'alert' : 'status'}>{message}</p> : null}
        </div>
        <div className="dealer-setup__progress">
          <span id="dealer-setup-progress-label">{completeCount} of {items.length} complete</span>
          <div
            className="dealer-setup__track"
            role="progressbar"
            aria-labelledby="dealer-setup-progress-label"
            aria-valuenow={completeCount}
            aria-valuemin={0}
            aria-valuemax={items.length}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
        </div>
      </header>
      <ol className="dealer-setup__list" style={{ gridTemplateRows: `repeat(${rows}, auto)` }}>
        {items.map((item) => {
          const destination = dealerSetupDestination(item.id)
          const manual = isManualChecklistItem(item.id)
          const done = checklistBoxChecked(item.status, checks[item.id], manual)
          const canToggle = manual && phase === 'ready' && !savingKeys.includes(item.id)
          const copy = (
            <span className="dealer-setup__copy">
              <strong>{item.title}</strong>
              <span className="sr-only">{labels[item.status]}. </span>
              <p>{item.detail}{destination ? '' : ' There is no portal screen for this step, so it stays a manual confirmation.'}</p>
            </span>
          )
          return (
            <li key={item.id} data-setup-id={item.id}>
              <div className="dealer-setup__row">
                {manual ? (
                  <button
                    type="button"
                    className={`dd-check${done ? ' dd-check--ready' : ''}`}
                    aria-pressed={done}
                    aria-busy={savingKeys.includes(item.id)}
                    aria-label={`${item.title} checklist item`}
                    disabled={!canToggle}
                    onClick={() => void toggleManual(item.id, item.title, done)}
                  >
                    {done ? <DealerOutlineIcon name="check" /> : null}
                  </button>
                ) : (
                  <span className={`dd-check${done ? ' dd-check--ready' : ''}`} aria-hidden="true">
                    {done ? <DealerOutlineIcon name="check" /> : null}
                  </span>
                )}
                {destination ? (
                  <Link
                    className="dealer-setup__link"
                    to={destinationHref(destination, dealerId)}
                    aria-label={`Go to ${destination.tabLabel}: ${destination.targetLabel}`}
                    onClick={(event) => openDestination(event, destination)}
                  >
                    {copy}
                  </Link>
                ) : (
                  <div className="dealer-setup__static">{copy}</div>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
