import {
  LOGO_PLACEMENT_CHOICES,
  LOGO_PLACEMENT_LABEL,
  type LogoPlacementChoice,
} from '../features/branding-studio/logoPlacement'

/**
 * Homepage spot: Header or Hero, one radio group. Picking one moves the logo there and takes it
 * out of the other. The chosen control is filled.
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
          return (
            <label key={choice} className={`studio-placement__card${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`} data-placement={choice}>
              <input
                type="radio"
                name="studio-logo-placement"
                value={choice}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(choice)}
                // Choosing the placement that is already shown still counts (it confirms a saved Both / No Logo as Header).
                onClick={() => { if (selected) onChange(choice) }}
              />
              <span className="studio-placement__text">
                <strong>{LOGO_PLACEMENT_LABEL[choice]}{selected ? <span className="studio-placement__check" aria-label="selected"> ✓</span> : null}</strong>
              </span>
            </label>
          )
        })}
      </div>
    </section>
  )
}
