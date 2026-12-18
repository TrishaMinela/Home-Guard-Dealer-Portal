import {
  LOGO_PLACEMENT_CHOICES,
  LOGO_PLACEMENT_LABEL,
  type LogoPlacementChoice,
} from '../features/branding-studio/logoPlacement'

/**
 * Homepage spot: Header or Hero, one compact segmented control. Picking one moves the logo there
 * and takes it out of the other.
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
    <div className="studio-seg studio-placement" id="studio-logo-placement" role="radiogroup" aria-label="Logo Placement">
      {LOGO_PLACEMENT_CHOICES.map((choice) => {
        const selected = value === choice
        const disabled = !hasLogo && !selected
        return (
          <label key={choice} className={`studio-seg__btn studio-placement__card${selected ? ' is-selected' : ''}${disabled ? ' is-disabled' : ''}`} data-placement={choice}>
            <input
              type="radio"
              name="studio-logo-placement"
              value={choice}
              checked={selected}
              disabled={disabled}
              onChange={() => onChange(choice)}
              onClick={() => { if (selected) onChange(choice) }}
            />
            <span>{LOGO_PLACEMENT_LABEL[choice]}</span>
            {selected ? <span className="studio-placement__check" aria-label="selected">✓</span> : null}
          </label>
        )
      })}
    </div>
  )
}
