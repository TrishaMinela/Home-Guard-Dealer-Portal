// First-time welcome tutorial for dealer users: step content and the saved completion state.
//
// Completion and progress are stored per user in the Supabase Auth user's own user_metadata under TUTORIAL_METADATA_KEY.
// It is a display preference only. Nothing reads it for access control, and no database policy or function
// looks at user_metadata, so a user changing it can only change whether their own tutorial opens by itself.

export type DealerTutorialRole = 'dealer_admin' | 'member'

/**
 * Who is taking the tour. Every role gets onboarding for the pages it can actually open:
 * - dealer_admin, member: the Dealer Portal (members get only Dashboard, Leads and Marketing Tools).
 * - hgi_representative: a Home Guard admin with no billing permission.
 * - billing_admin: a Home Guard admin with the internal billing permission (isInternalBillingAdmin).
 * - super_admin: a Home Guard admin who manages Portal administrators (isBillingAccessManager).
 * The three Home Guard roles come from the same checks AdminLayout uses for its menu: see adminTutorialRole.
 */
export type TutorialRole = DealerTutorialRole | 'hgi_representative' | 'billing_admin' | 'super_admin'

/** Same rule as AdminLayout: the access manager outranks the billing admin, who outranks a plain Home Guard admin. */
export function adminTutorialRole(isBillingAccessManager: boolean, isInternalBillingAdmin: boolean): TutorialRole {
  if (isBillingAccessManager) return 'super_admin'
  if (isInternalBillingAdmin) return 'billing_admin'
  return 'hgi_representative'
}

/**
 * pending     = set once, right after an invited user creates their password. Only this opens the tutorial by itself.
 * in_progress = the user left partway (closed it, or used a step's action button). `step` says which step comes next.
 *               Never opens by itself; the ⓘ button offers Continue.
 * completed   = the user chose Finish (or the last step's action button).
 * skipped     = the user chose Skip Tutorial, or closed it right away on the first step of the automatic tutorial.
 * No value    = an account that existed before the tutorial, or that never went through the invitation. It never opens by itself.
 * completed and skipped are final: nothing ever changes them back.
 */
export type TutorialStatus = 'pending' | 'in_progress' | 'completed' | 'skipped'

export const TUTORIAL_METADATA_KEY = 'hgi_welcome_tutorial'
export const TUTORIAL_VERSION = 1

export type TutorialMetadata = { version: number; status: TutorialStatus; step?: TutorialStepId; updated_at: string }

export type TutorialStepId =
  | 'dashboard' | 'company' | 'branding' | 'leads' | 'marketing'
  | 'admin_dashboard' | 'admin_dealers' | 'admin_leads' | 'admin_inventory' | 'admin_ai_usage' | 'admin_billing' | 'admin_billing_access' | 'admin_users'

export type TutorialStep = {
  id: TutorialStepId
  title: string
  /** One or two sentences. */
  text: string
  /** The prominent button on the step. It closes the popup and opens `path`. */
  actionLabel: string
  /** Portal route the action button opens. A step is never offered to a role that cannot open its page. */
  path:
    | '/dashboard' | '/company' | '/company/branding' | '/leads' | '/marketing'
    | '/admin' | '/admin/dealers' | '/admin/leads' | '/admin/inventory' | '/admin/ai-usage' | '/admin/billing' | '/admin/billing/access' | '/admin/users'
  /** Dealer Portal steps only: true when a Dealer Member cannot open the page. */
  adminOnly: boolean
  /** The roles that get this step. */
  roles: readonly TutorialRole[]
}

export const WELCOME_TITLE = 'Welcome to Your Dealer Portal!'
export const WELCOME_DESCRIPTION = "Your Dealer Portal is where you can manage your company information, customize your Door Builder, view customer leads, and access marketing materials. Here's how to get started."

/** Dealer Members cannot edit company details or the Door Builder, so their welcome text names only what they can use. */
export const WELCOME_DESCRIPTION_MEMBER = "Your Dealer Portal is where you can view customer leads and access marketing materials for your dealership. Here's how to get started."

export const WELCOME_TITLE_HGI = 'Welcome to the Home Guard Admin Portal!'
export const WELCOME_DESCRIPTION_HGI_REPRESENTATIVE = "The Admin Portal is where you manage dealerships, review customer leads and keep the Door Builder inventory current. Here's how to get started."
export const WELCOME_DESCRIPTION_BILLING_ADMIN = "The Admin Portal is where you manage dealerships and leads, and where you track AI usage and billing. Here's how to get started."
export const WELCOME_DESCRIPTION_SUPER_ADMIN = "The Admin Portal is where you manage dealerships and leads, track AI usage, control who can administer billing, and invite and manage your internal team. Here's how to get started."

export function isHgiTutorialRole(role: string | null | undefined) {
  return role === 'hgi_representative' || role === 'billing_admin' || role === 'super_admin'
}

export function welcomeTitle(role: string | null | undefined) {
  return isHgiTutorialRole(role) ? WELCOME_TITLE_HGI : WELCOME_TITLE
}

/** Small line above the title. */
export function tutorialEyebrow(role: string | null | undefined) {
  return isHgiTutorialRole(role) ? 'Home Guard Admin Portal' : 'Home Guard Dealer Portal'
}

/** The line shown on every step after the first. */
export function tourIntro(role: string | null | undefined) {
  if (role === 'member') return 'A quick tour of the pages you can use.'
  return isHgiTutorialRole(role) ? 'A quick tour of the Admin Portal.' : 'A quick tour of your Dealer Portal.'
}

export function tutorialHelpLabel(role: string | null | undefined) {
  return isHgiTutorialRole(role) ? 'Open the Admin Portal tutorial' : 'Open the Dealer Portal tutorial'
}

export function welcomeDescription(role: string | null | undefined) {
  if (role === 'hgi_representative') return WELCOME_DESCRIPTION_HGI_REPRESENTATIVE
  if (role === 'billing_admin') return WELCOME_DESCRIPTION_BILLING_ADMIN
  if (role === 'super_admin') return WELCOME_DESCRIPTION_SUPER_ADMIN
  return isTutorialAdmin(role) ? WELCOME_DESCRIPTION : WELCOME_DESCRIPTION_MEMBER
}

const dashboard: TutorialStep = {
  id: 'dashboard',
  title: 'Dashboard',
  text: 'See your latest leads, submissions and dealership activity in one place.',
  actionLabel: 'Go to Dashboard',
  path: '/dashboard',
  adminOnly: false,
  roles: ['dealer_admin', 'member'],
}

const company: TutorialStep = {
  id: 'company',
  title: 'Company Profile',
  text: 'Keep your company information, contact details and website address up to date.',
  actionLabel: 'Open Company Profile',
  path: '/company',
  adminOnly: true,
  roles: ['dealer_admin'],
}

const branding: TutorialStep = {
  id: 'branding',
  title: 'Website Branding Studio',
  text: 'Upload your logo, choose where it appears, adjust your colors and preview your changes. Logo files save right away; placement, size and colors need Save Changes.',
  actionLabel: 'Customize Branding',
  path: '/company/branding',
  adminOnly: true,
  roles: ['dealer_admin'],
}

const leads: TutorialStep = {
  id: 'leads',
  title: 'Leads',
  text: "View your contacts and explore each customer's door designs and submissions.",
  actionLabel: 'View Leads',
  path: '/leads',
  adminOnly: false,
  roles: ['dealer_admin', 'member'],
}

const marketing: TutorialStep = {
  id: 'marketing',
  title: 'Marketing Tools',
  text: "Download marketing banners and copy your dealership's Door Builder link for your website.",
  actionLabel: 'Open Marketing Tools',
  path: '/marketing',
  adminOnly: false,
  roles: ['dealer_admin', 'member'],
}

const HGI_ALL: readonly TutorialRole[] = ['hgi_representative', 'billing_admin', 'super_admin']

const adminDashboard: TutorialStep = {
  id: 'admin_dashboard',
  title: 'Dashboard',
  text: 'See dealership and lead activity, plus any notifications that need your attention.',
  actionLabel: 'Go to Dashboard',
  path: '/admin',
  adminOnly: false,
  roles: HGI_ALL,
}

const adminDealers: TutorialStep = {
  id: 'admin_dealers',
  title: 'Dealers',
  text: "Open a dealership to review its profile, logos, users and Door Builder setup.",
  actionLabel: 'Open Dealers',
  path: '/admin/dealers',
  adminOnly: false,
  roles: HGI_ALL,
}

const adminLeads: TutorialStep = {
  id: 'admin_leads',
  title: 'All Leads',
  text: 'Search customer contacts and Door Builder submissions across every dealership.',
  actionLabel: 'View All Leads',
  path: '/admin/leads',
  adminOnly: false,
  roles: HGI_ALL,
}

const adminInventory: TutorialStep = {
  id: 'admin_inventory',
  title: 'Inventory',
  text: 'Manage the door styles and product details that the Door Builder offers.',
  actionLabel: 'Open Inventory',
  path: '/admin/inventory',
  adminOnly: false,
  roles: HGI_ALL,
}

const adminAiUsage: TutorialStep = {
  id: 'admin_ai_usage',
  title: 'AI Usage',
  text: 'Follow how the Door Builder uses AI and review any issues that need attention.',
  actionLabel: 'Open AI Usage',
  path: '/admin/ai-usage',
  adminOnly: false,
  roles: ['billing_admin', 'super_admin'],
}

const adminBilling: TutorialStep = {
  id: 'admin_billing',
  title: 'Billing',
  text: 'Review usage charges, invoices and billing details for each account.',
  actionLabel: 'Open Billing',
  path: '/admin/billing',
  adminOnly: false,
  roles: ['billing_admin'],
}

const adminBillingAccessBilling: TutorialStep = {
  id: 'admin_billing_access',
  title: 'Billing Access',
  text: 'See who can view billing for each account.',
  actionLabel: 'Open Billing Access',
  path: '/admin/billing/access',
  adminOnly: false,
  roles: ['billing_admin'],
}

const adminBillingAccessSuper: TutorialStep = {
  id: 'admin_billing_access',
  title: 'Billing Access',
  text: 'Choose who can administer billing and Portal access, and who can see billing for each account.',
  actionLabel: 'Open Billing Access',
  path: '/admin/billing/access',
  adminOnly: false,
  roles: ['super_admin'],
}

/** Super Admin only, the same check as the User Management menu item and route (isBillingAccessManager). */
const adminUsers: TutorialStep = {
  id: 'admin_users',
  title: 'User Management',
  text: 'Invite Home Guard Industries team members and choose their role: Super Admin, Billing Admin or HGI Representative.',
  actionLabel: 'Open User Management',
  path: '/admin/users',
  adminOnly: false,
  roles: ['super_admin'],
}

const ALL_STEPS: readonly TutorialStep[] = [
  dashboard, company, branding, leads, marketing,
  adminDashboard, adminDealers, adminLeads, adminInventory, adminAiUsage, adminBilling, adminBillingAccessBilling, adminBillingAccessSuper, adminUsers,
]

export function isTutorialAdmin(role: string | null | undefined): role is 'dealer_admin' {
  // Same rule as the portal's own role gating: anything other than an explicit Dealer Admin is a Dealer Member.
  return role === 'dealer_admin'
}

/** Admins get all five steps. Members get only the steps that are not admin-only, so no step can point at a page they cannot open. */
export function tutorialSteps(role: TutorialRole): readonly TutorialStep[] {
  return ALL_STEPS.filter((step) => step.roles.includes(role))
}

/** The step's page, or null when this role may not open it. Every action button goes through this. */
export function tutorialStepPath(role: TutorialRole, step: TutorialStep): TutorialStep['path'] | null {
  return step.roles.includes(role) ? step.path : null
}

function savedValue(metadata: unknown): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== 'object') return null
  const value = (metadata as Record<string, unknown>)[TUTORIAL_METADATA_KEY]
  return value && typeof value === 'object' ? value as Record<string, unknown> : null
}

const STATUSES: readonly TutorialStatus[] = ['pending', 'in_progress', 'completed', 'skipped']

/** Reads the saved state from a Supabase user's user_metadata. Anything unexpected counts as "no value". */
export function tutorialStatusFromMetadata(metadata: unknown): TutorialStatus | null {
  const status = savedValue(metadata)?.status
  return STATUSES.find((known) => known === status) ?? null
}

/** The step a user left at (only meaningful with status in_progress). */
export function tutorialStepFromMetadata(metadata: unknown): TutorialStepId | null {
  const step = savedValue(metadata)?.step
  return ALL_STEPS.find((known) => known.id === step)?.id ?? null
}

export function tutorialMetadata(status: TutorialStatus, step?: TutorialStepId | null, now = new Date()): Record<string, TutorialMetadata> {
  const value: TutorialMetadata = { version: TUTORIAL_VERSION, status, updated_at: now.toISOString() }
  if (status === 'in_progress' && step) value.step = step
  return { [TUTORIAL_METADATA_KEY]: value }
}

/** Where a user left off: the saved step's position in their own step list, or null when there is nothing to continue. */
export function resumeIndex(role: TutorialRole, status: TutorialStatus | null, step: TutorialStepId | null): number | null {
  if (status !== 'in_progress' || !step) return null
  const index = tutorialSteps(role).findIndex((item) => item.id === step)
  return index > 0 ? index : null
}

export type LeaveReason = 'skip' | 'finish' | 'dismiss' | 'action'
export type TutorialSave = { status: Exclude<TutorialStatus, 'pending'>; step?: TutorialStepId }

/**
 * What to save when the popup closes, or null to save nothing.
 * - completed and skipped are final: never rewritten.
 * - Skip and Finish are final choices (saved for an invited or in-progress user; an existing account with nothing
 *   saved writes nothing). A last-step action button also finishes the tour.
 * - Any other way out keeps the user's place (in_progress, at the next step), except that closing the automatic
 *   tutorial on its very first step counts as skipping it, so it never opens by itself again.
 */
export function stateOnLeave(
  role: TutorialRole,
  current: TutorialStatus | null,
  reason: LeaveReason,
  index: number,
): TutorialSave | null {
  if (current === 'completed' || current === 'skipped') return null
  // An existing account with nothing saved has no tutorial state to finish or skip, so those write nothing.
  if (current === null && (reason === 'skip' || reason === 'finish')) return null
  if (reason === 'skip') return { status: 'skipped' }
  if (reason === 'finish') return { status: 'completed' }
  const steps = tutorialSteps(role)
  if (reason === 'action') {
    if (index < steps.length - 1) return { status: 'in_progress', step: steps[index + 1].id }
    return current === null ? null : { status: 'completed' }
  }
  // dismiss (× or Escape)
  if (index === 0) return current === 'pending' ? { status: 'skipped' } : null
  return { status: 'in_progress', step: steps[index].id }
}

/** Same-device backup, so Finish or Skip sticks on this browser even if saving to the account fails once. */
export function tutorialDeviceKey(userId: string) {
  return `hgi:welcome-tutorial:v${TUTORIAL_VERSION}:${userId}`
}

/** On this device the user already finished, skipped or left partway, so the automatic tutorial must not open again. */
export function isTutorialDone(status: TutorialStatus | null | undefined) {
  return status === 'completed' || status === 'skipped' || status === 'in_progress'
}

/** Opens by itself only for a user marked pending by the invitation and not finished or skipped on this device. */
export function shouldAutoOpenTutorial(saved: TutorialStatus | null, device: TutorialStatus | null) {
  return saved === 'pending' && !isTutorialDone(device)
}
