import { parseHexColor, readableColorText, readableTextOn } from './contrast.ts'

/**
 * Automatic text contrast for the Branding Studio live previews (Main HGI and dealer, desktop and mobile).
 * Same rule as the Door Builder (contrast.ts, mirrored from the Door Builder):
 * - a filled button's text and icons are black or white, whichever reads better on that button's actual color;
 * - text drawn in the Button or Accent color stays that color when it reaches 4.5:1 on the surface it sits on,
 *   otherwise it is black (white only on a dark surface where black misses too).
 *
 * Only the preview is affected. Nothing here reads or writes saved branding: the inputs are the colors the preview
 * is already drawing (the effective Button color, and the effective Accent Color with "Match Button Color" resolved).
 */

/** Cards and the Visualizer page are always white in the preview (see doorBuilderPreview.css). */
export const PREVIEW_CARD_SURFACE = '#ffffff'
export const PREVIEW_PAGE_SURFACE = '#ffffff'

export type PreviewContrastInput = {
  /** Effective Button color (hex). */
  button: string
  /** Header color, which a transparent header button sits on. */
  headerBackground: string
  /** Footer color as painted: the saved Footer color, else the brand secondary (the same fallback as the live Door Builder). */
  footerBackground: string
  /** What the header button is filled with when the dealer saved no header text color (the header's own ink). */
  headerButtonDefaultBackground: string
  /** Effective Accent Color as painted: `chosen` is the saved choice (Match Button Color resolved), `visible` is the shade used for marks and fills. */
  accent: { chosen: string; visible: string }
  /** The resolved --db-* variables the preview already applies (the saved header colors). */
  appearanceVars: Record<string, string | undefined>
}

/**
 * CSS custom properties for the preview root. Stylesheets read them with the old color as the fallback, so a preview
 * without them draws exactly as before.
 */
export function brandingPreviewContrastVars(input: PreviewContrastInput): Record<string, string> {
  const { button, accent, appearanceVars: vars } = input
  const headerButtonFill = vars['--db-header-button-background']
  const headerButtonSurface = headerButtonFill === 'transparent'
    ? input.headerBackground
    : parseHexColor(headerButtonFill) ?? input.headerButtonDefaultBackground
  return {
    // Filled buttons: Button color fills (Next, Start Building, Feedback, Upload, selected toggle) and the accent pill.
    '--dealer-primary-foreground': readableTextOn(button),
    '--dealer-accent-foreground': readableTextOn(accent.visible),
    // Text drawn in the Button color or the Accent Color, on the surface it is drawn on.
    '--pv-button-text-on-card': readableColorText(button, PREVIEW_CARD_SURFACE),
    '--pv-accent-text-on-card': readableColorText(accent.chosen, PREVIEW_CARD_SURFACE),
    '--pv-button-text-on-page': readableColorText(button, PREVIEW_PAGE_SURFACE),
    // The header's website button when the dealer saved no header text color.
    '--pv-header-button-text': readableTextOn(headerButtonSurface),
    // Footer text, links and icons when no footer text color was saved: black or white, whichever reads better on the
    // footer color itself. For every saved dealer today this is the same color the live Door Builder footer uses.
    '--pv-footer-text': readableTextOn(input.footerBackground),
  }
}
