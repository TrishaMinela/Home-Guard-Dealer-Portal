import {
  LOGO_PLACEMENT_CHOICES,
  LOGO_PLACEMENT_DESCRIPTION,
  LOGO_PLACEMENT_LABEL,
  placementAreas,
  type LogoPlacementChoice,
} from '../features/branding-studio/logoPlacement'

/** A tiny website: the navigation bar on top, the homepage hero with its headline below. The chosen spots hold a logo. */
function PlacementIllustration({ placement }: { placement: LogoPlacementChoice }) {
  const areas = placementAreas(placement)
  const header = areas.includes('header')
  const hero = areas.includes('hero')
  return (
    <svg className="studio-placement__art" viewBox="0 0 120 76" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="118" height="74" rx="6" className="studio-placement__page" />
      <rect x="1" y="1" width="118" height="17" rx="6" className={`studio-placement__bar${header ? ' is-on' : ''}`} />
      <rect x="1" y="12" width="118" height="6" className={`studio-placement__bar${header ? ' is-on' : ''}`} />
      <rect x="78" y="8" width="10" height="3" rx="1.5" className="studio-placement__line" />
      <rect x="92" y="8" width="10" height="3" rx="1.5" className="studio-placement__line" />
      <rect x="106" y="8" width="7" height="3" rx="1.5" className="studio-placement__line" />
      {header ? <rect x="8" y="5" width="24" height="9" rx="2" className="studio-placement__logo" /> : null}
      <rect x="8" y="24" width="104" height="44" rx="4" className={`studio-placement__hero${hero ? ' is-on' : ''}`} />
      {hero ? <rect x="44" y="29" width="32" height="10" rx="2" className="studio-placement__logo" /> : null}
      <rect x="28" y={hero ? 44 : 38} width="64" height="5" rx="2.5" className="studio-placement__headline" />
      <rect x="38" y={hero ? 53 : 47} width="44" height="3" rx="1.5" className="studio-placement__line" />
      {placement === 'none' ? <path d="M48 31 L72 55 M72 31 L48 55" className="studio-placement__off" /> : null}
    </svg>
  )
}

/**
 * "Where should your logo appear?": the first decision on the Logos tab. Four cards (one radio group); the chosen
 * card is outlined, tinted and marked "Selected". Cards that need a logo file are disabled until one exists.
 */
export function LogoPlacementPicker({
  value,
  saved,
  hasLogo,
  onChange,
}: {
  value: LogoPlacementChoice
  saved: LogoPlacementChoice
  hasLogo: boolean
  onChange: (value: LogoPlacementChoice) => void
}) {
  return (
    <section className="studio-placement" id="studio-logo-placement" aria-labelledby="studio-logo-placement-title">
      <div className="studio-placement__head">
        <h3 id="studio-logo-placement-title">Where should your logo appear?</h3>
        {value !== saved ? <span className="studio-logo__status studio-logo__status--unsaved" role="status">Unsaved</span> : null}
      </div>
      <p className="studio-placement__intro">
        Pick one. <strong>Header</strong> is the navigation bar at the top of every page. <strong>Hero</strong> is the big
        homepage introduction, above the main headline.
      </p>
      <div className="studio-placement__cards" role="radiogroup" aria-labelledby="studio-logo-placement-title">
        {LOGO_PLACEMENT_CHOICES.map((choice) => {
          const selected = value === choice
          const disabled = !hasLogo && choice !== 'none' && !selected
          const descriptionId = `studio-logo-placement-${choice}-desc`
          return (
            <label key={choice} className={`studio-placement__card${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`} data-placement={choice}>
              <input
                type="radio"
                name="studio-logo-placement"
                value={choice}
                checked={selected}
                disabled={disabled}
                aria-describedby={descriptionId}
                onChange={() => onChange(choice)}
              />
              <PlacementIllustration placement={choice} />
              <span className="studio-placement__text">
                <strong>{LOGO_PLACEMENT_LABEL[choice]}</strong>
                <small id={descriptionId}>{disabled ? 'Upload a logo first.' : LOGO_PLACEMENT_DESCRIPTION[choice]}</small>
              </span>
              {selected ? <span className="studio-placement__check"><span aria-hidden="true">✓ </span>Selected</span> : null}
            </label>
          )
        })}
      </div>
    </section>
  )
}
