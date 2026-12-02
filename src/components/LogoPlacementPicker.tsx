import {
  LOGO_PLACEMENT_CHOICES,
  LOGO_PLACEMENT_DESCRIPTION,
  LOGO_PLACEMENT_LABEL,
  type LogoPlacementChoice,
} from '../features/branding-studio/logoPlacement'

/** A tiny website: the navigation bar on top, the homepage hero below. The chosen spot holds the logo. */
function PlacementIllustration({ placement }: { placement: LogoPlacementChoice }) {
  const header = placement === 'header'
  const hero = placement === 'hero'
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
    </svg>
  )
}

/**
 * Logo Placement: exactly two cards, Header and Hero, one radio group. Picking one moves the logo there and takes it
 * out of the other, so only one can be on. The chosen card is outlined and tinted.
 */
export function LogoPlacementPicker({
  value,
  hasLogo,
  onChange,
}: {
  value: LogoPlacementChoice
  hasLogo: boolean
  onChange: (value: LogoPlacementChoice) => void
}) {
  return (
    <section className="studio-section studio-placement" id="studio-logo-placement" aria-labelledby="studio-logo-placement-title">
      <h3 id="studio-logo-placement-title">Logo Placement</h3>
      <div className="studio-placement__cards" role="radiogroup" aria-labelledby="studio-logo-placement-title">
        {LOGO_PLACEMENT_CHOICES.map((choice) => {
          const selected = value === choice
          const disabled = !hasLogo && !selected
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
                // Choosing the placement that is already shown still counts (it confirms a saved Both / No Logo as Header).
                onClick={() => { if (selected) onChange(choice) }}
              />
              <PlacementIllustration placement={choice} />
              <span className="studio-placement__text">
                <strong>{LOGO_PLACEMENT_LABEL[choice]}{selected ? <span className="studio-placement__check" aria-label="selected"> ✓</span> : null}</strong>
                <small id={descriptionId}>{LOGO_PLACEMENT_DESCRIPTION[choice]}</small>
              </span>
            </label>
          )
        })}
      </div>
    </section>
  )
}
