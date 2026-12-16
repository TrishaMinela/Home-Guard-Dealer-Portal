import { useEffect, useId, useState, type CSSProperties } from 'react'
import { VISUALIZER_BASE_URL } from '../../config/visualizer'
import { supabase } from '../../lib/supabase'
import { readableTextOn } from '../../utils/contrast'
import { EmbedOriginManager, type ManagedEmbedOrigin } from './EmbedOriginManager'
import { AVAILABILITY_COPY, isEmbedAvailabilityState, type EmbedAvailabilityState } from './embedAvailability'
import {
  EMBED_INSTALL_GUIDES,
  EMBED_INSTALL_SHARED_NOTE,
  PSW_SOURCE_BRANDS,
  dealerUsesPswSource,
  embedScriptUrl,
  embedSnippet,
  embedVisualizerUrl,
  isEmbedDealerSlug,
  isPswSourceBrand,
  standaloneVisualizerUrl,
  type PswSourceBrand,
} from './embedInstall'
import './visualizer-installation.css'

export type VisualizerInstallDealer = {
  id: string
  company_name: string
  slug: string
  logo_url?: string | null
  primary_color?: string | null
  secondary_color?: string | null
}

type Props = {
  dealer: VisualizerInstallDealer
  /** Super Admin only. Dealer Admins can copy code and do not see this control. */
  canManageDomains: boolean
  /** In-memory domains for previews. Omit on the live page so the Portal API is used. */
  previewOrigins?: ManagedEmbedOrigin[]
  layout?: 'admin' | 'dealer'
  /** Skip the live check. Harnesses pass a state; the signed-in Portal omits this. */
  availabilityPreview?: EmbedAvailabilityState
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // Fall through when clipboard access is blocked.
    }
  }
  const field = document.createElement('textarea')
  field.value = value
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

function EmbedPreview({ dealer, src, viewport }: { dealer: VisualizerInstallDealer; src: string; viewport: 'desktop' | 'mobile' }) {
  const header = dealer.secondary_color?.trim() || '#12233d'
  const accent = dealer.primary_color?.trim() || '#0d666c'
  const ink = readableTextOn(header)
  const accentInk = readableTextOn(accent)
  const [logoFailed, setLogoFailed] = useState(false)
  return (
    <figure className={`viz-install__preview viz-install__preview--${viewport}`} data-viewport={viewport}>
      <figcaption>{viewport === 'desktop' ? 'Desktop' : 'Mobile'}</figcaption>
      <div className="viz-install__chrome" role="img" aria-label={`${viewport === 'desktop' ? 'Desktop' : 'Mobile'} preview of the compact embed for ${dealer.company_name}. This preview stays in the Portal.`}>
        <div className="viz-install__mock" style={{ '--viz-header': header, '--viz-ink': ink, '--viz-accent': accent, '--viz-accent-ink': accentInk } as CSSProperties}>
          <header className="viz-install__mock-header">
            {dealer.logo_url && !logoFailed ? <img src={dealer.logo_url} alt="" onError={() => setLogoFailed(true)} /> : <span className="viz-install__mark" aria-hidden="true">{dealer.company_name.slice(0, 1)}</span>}
            <strong>{dealer.company_name}</strong>
          </header>
          <div className="viz-install__mock-accent" />
          <div className="viz-install__mock-body">
            <p>Find and customize your door</p>
            <ol>
              <li>Photo</li>
              <li>Style</li>
              <li>Glass</li>
              <li>Door</li>
            </ol>
          </div>
          <footer>Powered by Home Guard Industries</footer>
        </div>
      </div>
      <p className="viz-install__src"><span>Embed address</span> <code>{src}</code></p>
    </figure>
  )
}

export function VisualizerInstallation({ dealer, canManageDomains, previewOrigins, layout = 'admin', availabilityPreview }: Props) {
  const sourceId = useId()
  const slug = dealer.slug.trim()
  const psw = dealerUsesPswSource(slug)
  const [source, setSource] = useState<PswSourceBrand>('peoriasiding')
  const [availability, setAvailability] = useState(availabilityPreview ? { ...AVAILABILITY_COPY[availabilityPreview], state: availabilityPreview, framingOrigins: [] as string[] } : null)
  const [checking, setChecking] = useState(!availabilityPreview)
  useEffect(() => {
    if (availabilityPreview) return
    let current = true
    void (async () => {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error('signed out')
      const response = await fetch(`/api/dealer-embed-availability?dealerSlug=${encodeURIComponent(slug)}`, { headers: { Authorization: `Bearer ${token}` } })
      const payload = await response.json() as { state?: EmbedAvailabilityState; title?: string; message?: string; framingOrigins?: string[] }
      return payload
    })()
      .then((payload) => {
        if (!current) return
        const state = isEmbedAvailabilityState(payload.state) ? payload.state : 'not_verified'
        setAvailability({
          state,
          title: payload.title || AVAILABILITY_COPY[state].title,
          message: payload.message || AVAILABILITY_COPY[state].message,
          framingOrigins: Array.isArray(payload.framingOrigins) ? payload.framingOrigins : [],
        })
      })
      .catch(() => {
        if (!current) return
        setAvailability({ state: 'not_verified', ...AVAILABILITY_COPY.not_verified, framingOrigins: [] })
      })
      .finally(() => { if (current) setChecking(false) })
    return () => { current = false }
  }, [availabilityPreview, slug])
  const [feedback, setFeedback] = useState('')
  const [copyError, setCopyError] = useState('')
  const base = VISUALIZER_BASE_URL
  const usable = isEmbedDealerSlug(slug)
  const standalone = standaloneVisualizerUrl(slug, base)
  const embedSrc = embedVisualizerUrl(slug, psw ? source : null, base)
  const snippet = embedSnippet(slug, psw ? source : null, base)

  async function copy(value: string, success: string) {
    setCopyError('')
    const ok = await copyText(value)
    if (ok) setFeedback(success)
    else setCopyError('Copying was unavailable. Select the text and copy it manually.')
  }

  return (
    <section className={`content-card viz-install${layout === 'dealer' ? ' company-profile__card' : ''}`} aria-labelledby="visualizer-installation-title" data-dealer-slug={slug} data-can-manage-domains={canManageDomains ? 'yes' : 'no'}>
      <div className="content-card__header">
        <h2 id="visualizer-installation-title">Visualizer Installation</h2>
        <p>Share this dealer’s visualizer as a link, or embed it on a website. Branding comes from the saved Door Builder colors and logo. The standalone page is unchanged.</p>
      </div>
      <div className="viz-install__body">
        <p className="viz-install__release" role="status" data-availability={availability?.state ?? 'checking'}>
          <strong>{checking || !availability ? 'Checking the live Door Builder…' : availability.title}</strong>
          <span>{availability?.message}</span>
          {availability && availability.framingOrigins.length > 0 && <span>Allowed origins: {availability.framingOrigins.join(', ')}</span>}
        </p>
        {(feedback || copyError) && <p className={copyError ? 'viz-install__error' : 'viz-install__ok'} role={copyError ? 'alert' : 'status'}>{copyError || feedback}</p>}

        <section aria-labelledby="viz-standalone-title">
          <h3 id="viz-standalone-title">Standalone Link</h3>
          <p>The address customers already use. Opens in a new tab.</p>
          {usable ? <p className="viz-install__url"><code>{standalone}</code></p> : <p>This dealer does not have a public slug yet, so there is no link to copy.</p>}
          <div className="viz-install__actions">
            {usable ? (
              <a className="button button--primary" href={standalone} target="_blank" rel="noopener noreferrer">Open Visualizer</a>
            ) : (
              <button className="button button--primary" type="button" disabled>Open Visualizer</button>
            )}
            <button className="button button--outline" type="button" disabled={!usable} onClick={() => void copy(standalone, 'Link copied.')}>Copy Link</button>
          </div>
        </section>

        {psw && (
          <div className="filter-field viz-install__source">
            <label htmlFor={sourceId}>Source brand</label>
            <select id={sourceId} value={source} onChange={(event) => { if (isPswSourceBrand(event.target.value)) setSource(event.target.value) }}>
              {PSW_SOURCE_BRANDS.map((brand) => <option key={brand.id} value={brand.id}>{brand.label} ({brand.id})</option>)}
            </select>
            <p>Prairie Home Alliance only. The embed address includes the selected source. Other dealers ignore source. This choice is not saved, and it does not change lead delivery.</p>
          </div>
        )}

        <section aria-labelledby="viz-embed-title">
          <h3 id="viz-embed-title">Embed on Website</h3>
          <p>Paste this block into the dealer’s website. The iframe uses this dealer’s slug. The script resizes the frame. The preview below uses the saved logo and colors and does not load the Door Builder.</p>
          {snippet ? <pre className="viz-install__code"><code>{snippet}</code></pre> : <p>Embed code is unavailable until this dealer has a public slug.</p>}
          <div className="viz-install__actions">
            <button className="button button--outline" type="button" disabled={!snippet} onClick={() => void copy(snippet, 'Embed code copied.')}>Copy Embed Code</button>
          </div>
          <p className="viz-install__script">Resizing script: <code>{embedScriptUrl(base)}</code>. Installed frames start at 820 pixels tall, then the script sets the height from the page inside.</p>
          {usable && (
            <div className="viz-install__previews">
              <EmbedPreview dealer={dealer} src={embedSrc} viewport="desktop" />
              <EmbedPreview dealer={dealer} src={embedSrc} viewport="mobile" />
            </div>
          )}
          <h4>Installation</h4>
          <ul className="viz-install__guides">
            {EMBED_INSTALL_GUIDES.map((guide) => (
              <li key={guide.id}>
                <strong>{guide.title}</strong>
                <span>{guide.text}</span>
              </li>
            ))}
          </ul>
          <p>{EMBED_INSTALL_SHARED_NOTE}</p>
        </section>

        {canManageDomains ? (
          <EmbedOriginManager dealerId={dealer.id} dealerSlug={slug} previewOrigins={previewOrigins} />
        ) : (
          <section className="viz-install__domains" aria-labelledby="viz-domains-locked-title">
            <h3 id="viz-domains-locked-title">Approved website domains</h3>
            <p>A Super Admin records the exact HTTPS websites that may frame this visualizer. Dealer Admins can copy the installation code for their own dealership. Recording a domain in the Portal does not turn framing on.</p>
          </section>
        )}
      </div>
    </section>
  )
}
