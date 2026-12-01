import type { StudioSectionId } from './sections.ts'

export type GuideStep = {
  title: string
  body: string
  open?: { section: StudioSectionId; label: string }
}

/** Mirrors the real Website Branding Studio workflow. Keep it in step with BrandingStudioPage. */
export const BRANDING_GUIDE_STEPS: readonly GuideStep[] = [
  {
    title: 'Upload your logo',
    body: 'In Logos, choose Upload Original or Replace Logo. Logo files save right away.',
    open: { section: 'logos', label: 'Open Logos' },
  },
  {
    title: 'Choose where it appears',
    body: 'In Logos, pick Header or Hero for the homepage, then Original, White, or Black for each logo. Moving a logo never changes its color.',
    open: { section: 'logos', label: 'Open Logos' },
  },
  {
    title: 'Adjust your colors',
    body: 'In Colors, set the header, footer, button, and text colors.',
    open: { section: 'colors', label: 'Open Colors' },
  },
  {
    title: 'Review the preview',
    body: 'Check the Draft preview in Desktop and Mobile before you save.',
  },
  {
    title: 'Save your changes',
    body: 'Choose Save Changes. Discard Changes undoes anything not saved yet.',
  },
]

export function brandingGuideStorageKey(userId: string) {
  return `hgi:branding-studio-guide:v1:${userId}`
}
