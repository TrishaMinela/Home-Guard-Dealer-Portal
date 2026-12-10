import { useEffect, useRef, useState } from 'react'
import { getDealerVisualizerDisplayUrl, getDealerVisualizerUrl } from '../config/visualizer'
import { dealerVisualizerStatus, type DealerVisualizerSource } from '../utils/dealerDirectory'
import { DealerOutlineIcon } from './DealerOutlineIcon'
import '../styles/dealersDirectory.css'

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to the selection copy below (for example when the page is not secure).
    }
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.appendChild(field)
  field.select()
  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
  }
}

/**
 * The dealer's public, customer-facing Door Builder link. It is separate from the Portal records below it.
 * Dealer Details shows it above the tabs; the Marketing tab shows it once, inside Marketing Tools, as "Door Builder Link".
 * Its main action is "Open Live Website", the same name the Branding Studio uses for this same address.
 */
export function DealerVisualizerLink({ dealer, title = 'Public Door Builder', className }: {
  dealer: DealerVisualizerSource & { slug: string }
  title?: string
  className?: string
}) {
  const status = dealerVisualizerStatus(dealer)
  const slug = dealer.slug.trim()
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const displayUrl = slug ? getDealerVisualizerDisplayUrl(slug) : ''
  const openUrl = slug ? getDealerVisualizerUrl(slug) : ''

  async function copy() {
    const ok = await copyText(openUrl)
    setFeedback(ok ? { text: 'Link copied.', tone: 'ok' } : { text: 'Could not copy. Select the link and copy it manually.', tone: 'error' })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setFeedback(null), 4000)
  }

  return (
    <section className={`dd-door-link${className ? ` ${className}` : ''}`} aria-labelledby="dd-door-link-title">
      <div className="dd-door-link__copy">
        <h2 className="dd-door-link__title" id="dd-door-link-title">{title}</h2>
        <p className="dd-door-link__sub">
          {status.linkWorks ? 'Customer-facing page. Opens in a new tab.' : 'Not available to customers right now.'}
          {status.note ? <> <strong>{status.note}</strong></> : null}
        </p>
        {slug ? <span className={`dd-door-link__url${status.linkWorks ? '' : ' dd-door-link__url--off'}`}>{displayUrl}</span> : null}
        <p className={`dd-door-link__feedback${feedback?.tone === 'error' ? ' dd-door-link__feedback--error' : ''}`} role="status">{feedback?.text ?? ''}</p>
      </div>
      <div className="dd-door-link__actions">
        {status.linkWorks ? (
          <a className="button button--primary" href={openUrl} target="_blank" rel="noopener noreferrer">
            Open Live Website
            <DealerOutlineIcon name="external" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <button className="button button--primary" type="button" disabled>Open Live Website</button>
        )}
        <button className="button button--outline" type="button" disabled={!slug} onClick={() => void copy()}>Copy Link</button>
      </div>
    </section>
  )
}
