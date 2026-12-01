import { LOCATION_CHOICE_LABEL, type LogoArea } from '../features/branding-studio/logoChoices'
import type { LogoLocationChoices } from '../utils/logoLocations'

const AREAS: Array<{ area: LogoArea; label: string }> = [
  { area: 'header', label: 'Header' },
  { area: 'hero', label: 'Hero' },
]

/**
 * Jump links at the top of the Logos settings: Header and Hero, each with the logo it shows right now (draft).
 * Rendered outside the settings fieldset on purpose, so Dealer Members can also use it to look around.
 */
export function LogoLocationNav({ locations, focus, onSelect }: { locations: LogoLocationChoices; focus: LogoArea | null; onSelect: (area: LogoArea) => void }) {
  return (
    <nav className="studio-locnav" aria-label="Logo locations">
      <div className="studio-locnav__buttons">
        {AREAS.map(({ area, label }) => (
          <button
            key={area}
            type="button"
            className={`studio-locnav__button${focus === area ? ' is-active' : ''}`}
            aria-current={focus === area ? 'location' : undefined}
            aria-controls={`studio-location-${area}`}
            onClick={() => onSelect(area)}
          >
            <span className="studio-locnav__name">{label}</span>
            <span className={`studio-locnav__chip${locations[area] === 'none' ? ' is-none' : ''}`}>{LOCATION_CHOICE_LABEL[locations[area]]}</span>
          </button>
        ))}
      </div>
      <p className="studio-locnav__summary" data-testid="studio-locnav-summary">
        {AREAS.map(({ area, label }) => `${label}: ${LOCATION_CHOICE_LABEL[locations[area]]}`).join(' · ')}
        <span className="studio-locnav__hint"> A logo can show in the Header, the Hero, both or neither.</span>
      </p>
    </nav>
  )
}
