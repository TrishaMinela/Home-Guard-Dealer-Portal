import { useState } from 'react'
import { BRANDING_GUIDE_STEPS, brandingGuideStorageKey } from '../features/branding-studio/guide'
import type { StudioSectionId } from '../features/branding-studio/sections'

function readCollapsed(userId: string | undefined) {
  if (!userId) return false
  try {
    return window.localStorage.getItem(brandingGuideStorageKey(userId)) === 'collapsed'
  } catch {
    return false
  }
}

function writeCollapsed(userId: string | undefined, collapsed: boolean) {
  if (!userId) return
  try {
    const key = brandingGuideStorageKey(userId)
    if (collapsed) window.localStorage.setItem(key, 'collapsed')
    else window.localStorage.removeItem(key)
  } catch {
    // Storage can be unavailable (private mode). The guide still works for this visit.
  }
}

type BrandingStudioGuideProps = {
  /** Signed-in user. The collapsed choice is remembered per user on this device only. */
  userId?: string
  onOpenSection: (section: StudioSectionId) => void
}

export function BrandingStudioGuide({ userId, onOpenSection }: BrandingStudioGuideProps) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed(userId))

  function toggle(next: boolean) {
    setCollapsed(next)
    writeCollapsed(userId, next)
  }

  if (collapsed) {
    return (
      <div className="studio-guide is-collapsed">
        <button type="button" className="studio-guide__reopen" aria-expanded="false" aria-controls="studio-guide-steps" onClick={() => toggle(false)}>
          First time here? Show the 5-step setup guide
        </button>
      </div>
    )
  }

  return (
    <section className="studio-guide" aria-labelledby="studio-guide-title">
      <div className="studio-guide__head">
        <div>
          <h2 id="studio-guide-title">Set up your branding in 5 steps</h2>
          <p>New here? Follow these steps in order. On a tablet or phone, tap Edit Settings to see each option.</p>
        </div>
        <button type="button" className="studio-guide__hide" aria-expanded="true" aria-controls="studio-guide-steps" onClick={() => toggle(true)}>
          Hide guide
        </button>
      </div>
      <ol className="studio-guide__steps" id="studio-guide-steps">
        {BRANDING_GUIDE_STEPS.map((step, index) => (
          <li key={step.title} className="studio-guide__step">
            <span className="studio-guide__number" aria-hidden="true">{index + 1}</span>
            <div className="studio-guide__copy">
              <strong id={`studio-guide-step-${index + 1}`}>{step.title}</strong>
              <p>{step.body}</p>
              {step.open ? (
                <button type="button" className="studio-guide__open" aria-describedby={`studio-guide-step-${index + 1}`} title={step.open.label} onClick={() => onOpenSection(step.open!.section)}>Show me</button>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
