// First-time welcome tutorial for dealer users: step content and the saved completion state.
//
// Completion is stored per user in the Supabase Auth user's own user_metadata under TUTORIAL_METADATA_KEY.
// It is a display preference only. Nothing reads it for access control, and no database policy or function
// looks at user_metadata, so a user changing it can only change whether their own tutorial opens by itself.

export type DealerTutorialRole = 'dealer_admin' | 'member'

/**
 * pending   = set once, right after an invited user creates their password. Only this opens the tutorial by itself.
 * completed = the user chose Finish.
 * skipped   = the user chose Skip Tutorial or closed it.
 * No value  = an account that existed before the tutorial, or that never went through the invitation. It never opens by itself.
 */
export type TutorialStatus = 'pending' | 'completed' | 'skipped'

export const TUTORIAL_METADATA_KEY = 'hgi_welcome_tutorial'
export const TUTORIAL_VERSION = 1

export type TutorialMetadata = { version: number; status: TutorialStatus; updated_at: string }

export type TutorialIcon = 'dashboard' | 'company' | 'branding' | 'leads' | 'marketing'

export type TutorialStep = {
  id: TutorialIcon
  title: string
  /** Menu item where the feature lives. Only items the role can open are named. */
  where: string
  intro: string
  points: readonly string[]
  note?: string
}

export const WELCOME_TITLE = 'Welcome to Your Dealer Portal!'
export const WELCOME_DESCRIPTION = "Your Dealer Portal is where you can manage your company information, customize your Door Builder, view customer leads, and access marketing materials. Here's how to get started."

const dashboard: TutorialStep = {
  id: 'dashboard',
  title: 'Your Dashboard',
  where: 'Dashboard',
  intro: 'Your Dashboard is the first page you see after you sign in.',
  points: [
    'Lead numbers at the top: total contacts, new contacts this month and in the last 30 days, and total submissions.',
    'Recent Submissions shows the five newest Door Builder requests. Select one to open it.',
  ],
}

const company: TutorialStep = {
  id: 'company',
  title: 'Company Information',
  where: 'Company Profile',
  intro: 'Keep your dealership details up to date in Company Profile.',
  points: [
    'Edit your company name, primary contact, email, phone, website, and address.',
    'Choose Save Company Details when you are done.',
    'You can also request a new Door Builder web address there.',
  ],
}

const branding: TutorialStep = {
  id: 'branding',
  title: 'Website Branding Studio',
  where: 'Company Profile › Website Branding Studio',
  intro: 'Make your Door Builder look like your business.',
  points: [
    'In Logos, upload Logo 1 or Logo 2.',
    'Choose where your logo appears: Header, Hero, Both, or No Logo.',
    'Pick Original, White, or Black, and adjust the logo width.',
    'In Colors, set your website colors.',
    'Check the Draft preview, then choose Save Changes.',
  ],
  note: 'Logo files save right away. Placement, size, and color choices are saved only when you choose Save Changes.',
}

const leads: TutorialStep = {
  id: 'leads',
  title: 'Leads',
  where: 'Leads',
  intro: 'Leads lists the customers who used your Door Builder.',
  points: [
    'Each row is one contact. Requests from the same person are grouped together.',
    'Open a contact to see each of their Door Builder submissions separately.',
    'Search, filter by status, or export to a spreadsheet.',
  ],
}

const marketing: TutorialStep = {
  id: 'marketing',
  title: 'Marketing Tools',
  where: 'Marketing Tools',
  intro: 'Marketing Tools helps you send customers to your Door Builder.',
  points: [
    'Copy your Door Builder link to share it or add it to your website.',
    'Customize a banner with your logo, then download it as a PNG or JPG.',
    'Copy the embed code to place a banner on your website.',
  ],
}

const STEPS: Record<DealerTutorialRole, readonly TutorialStep[]> = {
  dealer_admin: [dashboard, company, branding, leads, marketing],
  // Members can use only Dashboard, Leads and Marketing Tools. No company or branding steps.
  member: [dashboard, leads, marketing],
}

export function tutorialSteps(role: DealerTutorialRole): readonly TutorialStep[] {
  return STEPS[role]
}

/** Reads the saved state from a Supabase user's user_metadata. Anything unexpected counts as "no value". */
export function tutorialStatusFromMetadata(metadata: unknown): TutorialStatus | null {
  if (!metadata || typeof metadata !== 'object') return null
  const value = (metadata as Record<string, unknown>)[TUTORIAL_METADATA_KEY]
  if (!value || typeof value !== 'object') return null
  const status = (value as Record<string, unknown>).status
  return status === 'pending' || status === 'completed' || status === 'skipped' ? status : null
}

export function tutorialMetadata(status: TutorialStatus, now = new Date()): Record<string, TutorialMetadata> {
  return { [TUTORIAL_METADATA_KEY]: { version: TUTORIAL_VERSION, status, updated_at: now.toISOString() } }
}

/** Same-device backup, so Finish or Skip sticks on this browser even if saving to the account fails once. */
export function tutorialDeviceKey(userId: string) {
  return `hgi:welcome-tutorial:v${TUTORIAL_VERSION}:${userId}`
}

export function isTutorialDone(status: TutorialStatus | null | undefined) {
  return status === 'completed' || status === 'skipped'
}

/** Opens by itself only for a user marked pending by the invitation and not finished or skipped on this device. */
export function shouldAutoOpenTutorial(saved: TutorialStatus | null, device: TutorialStatus | null) {
  return saved === 'pending' && !isTutorialDone(device)
}
