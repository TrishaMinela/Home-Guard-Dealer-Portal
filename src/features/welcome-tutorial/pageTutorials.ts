// Per-page tutorials: one registry of what each Portal page does, written once per role.
//
// The ⓘ Tutorial button beside a page title opens a short walkthrough for the page the user is on. Every step lists
// the roles that see it, so a walkthrough never mentions a feature the viewer cannot use (same idea as the welcome
// tutorial's steps). Nothing here is saved, nothing opens by itself, and nothing reads this for access control: the
// pages and routes decide access, this only describes what is already there.
//
// Pure data and functions (no React), so tests can check every page for every role.
import type { TutorialRole } from './tutorial.ts'

export type PageTutorialStep = {
  title: string
  text: string
  /** Roles that get this step. */
  roles: readonly TutorialRole[]
  /** Shown only when the Team Management tab exists in this build (see PageTutorialContext.hasTeamTab). */
  needsTeamTab?: boolean
}

export type PageTutorial = {
  /** Small line above the title in the popup, e.g. "Leads". */
  page: string
  intro: Partial<Record<TutorialRole, string>> & { default: string }
  steps: readonly PageTutorialStep[]
}

const DEALER_ADMIN = ['dealer_admin'] as const
const DEALER_ALL = ['dealer_admin', 'member'] as const
const HGI_ALL = ['hgi_representative', 'billing_admin', 'super_admin'] as const
const BILLING = ['billing_admin', 'super_admin'] as const

/** What the page can tell us about itself beyond the URL. */
export type PageTutorialContext = {
  /** The Team Management tab exists on Company Profile (another team adds it). */
  hasTeamTab?: boolean
  /** The Team Management tab is the one showing right now. */
  teamTabActive?: boolean
}

export type PageKey =
  | 'dealer_leads' | 'dealer_marketing' | 'dealer_company' | 'dealer_team' | 'dealer_branding' | 'dealer_settings'
  | 'admin_dealers' | 'admin_dealer_add'
  | 'admin_dealer_overview' | 'admin_dealer_company' | 'admin_dealer_branding' | 'admin_dealer_leads'
  | 'admin_dealer_marketing' | 'admin_dealer_crm' | 'admin_dealer_visualizer' | 'admin_dealer_access'
  | 'admin_leads' | 'admin_marketing_banners'
  | 'admin_ai_usage' | 'admin_billing' | 'admin_billing_access'
  | 'admin_inventory' | 'admin_inventory_category' | 'admin_inventory_review' | 'admin_door_styles' | 'admin_door_style'
  | 'admin_users' | 'admin_settings'

const leadsIntro = 'Every customer who contacts your dealership through the Door Builder shows up here.'

export const PAGE_TUTORIALS: Record<PageKey, PageTutorial> = {
  // ---------- Dealer Portal ----------
  dealer_leads: {
    page: 'Leads',
    intro: { default: leadsIntro },
    steps: [
      { title: 'Contacts and submissions', text: 'Each row is one contact, shown once however many times they submitted. Open a contact to see every submission, with their details and project.', roles: DEALER_ALL },
      { title: 'Search, filter and sort', text: 'Search by name, email, phone or ZIP, narrow by status, and sort to put the newest or oldest first.', roles: DEALER_ALL },
      { title: 'Export Submissions and Export Contacts', text: 'Export Submissions downloads one row per submission, repeats included. Export Contacts downloads one row per contact. Both follow your filters.', roles: DEALER_ALL },
    ],
  },
  dealer_marketing: {
    page: 'Marketing Tools',
    intro: { default: 'Everything you need to send customers to your Door Builder.' },
    steps: [
      { title: 'Use this on your website', text: 'Copy your Door Builder link, your Visualizer link, or the embed code to paste into your own site.', roles: DEALER_ALL },
      { title: 'Banner Library', text: 'Preview ready-made banners. Customize Banner puts your saved logo on a banner, lets you drag and resize it, and downloads the result.', roles: DEALER_ALL },
      { title: 'Your logos', text: 'Banners use the logos saved in the Website Branding Studio (Company Profile → Website Branding Studio).', roles: DEALER_ADMIN },
      { title: 'Need a logo added?', text: 'Banners use your dealership’s saved logo. A Dealer Admin at your dealership adds or changes logos.', roles: ['member'] },
    ],
  },
  dealer_company: {
    page: 'Company Profile',
    intro: { default: 'Keep your dealership’s details and its Door Builder up to date.' },
    steps: [
      { title: 'Company Details', text: 'Name, contact, website and address. Make changes, then choose Save Company Details.', roles: DEALER_ADMIN },
      { title: 'Website Branding Studio', text: 'Open the studio to manage logos, where they appear, and your Door Builder colors with a live preview.', roles: DEALER_ADMIN },
      { title: 'Website Address', text: 'See your current Visualizer URL and request a new one. Home Guard approves requests.', roles: DEALER_ADMIN },
      { title: 'Team Management', text: 'Invite teammates as a Dealer Admin or Dealer Member, and resend, change or remove their access, in the Team Management tab.', roles: DEALER_ADMIN, needsTeamTab: true },
    ],
  },
  dealer_team: {
    page: 'Team Management',
    intro: { default: 'Control who at your dealership can use the Portal.' },
    steps: [
      { title: 'Your team', text: 'Everyone with access to your dealership’s Portal, with their role (Dealer Admin or Dealer Member), status, when they were invited and when they were last active.', roles: DEALER_ADMIN },
      { title: 'Invite User', text: 'Enter an email address, choose Dealer Admin or Dealer Member (Dealer Member is the default), then Send Invitation.', roles: DEALER_ADMIN },
      { title: 'Resend or Cancel Invite', text: 'An invitation that has not been accepted can be sent again with Resend, or withdrawn with Cancel Invite.', roles: DEALER_ADMIN },
      { title: 'Make Admin, Make Member or Remove', text: 'Change someone’s role, or Remove their access. You confirm first. Their sign-in account is kept, and you can invite them again later.', roles: DEALER_ADMIN },
      { title: 'The last Dealer Admin', text: 'Your dealership always needs one active Dealer Admin. The last one can’t be removed or made a Dealer Member; make someone else an Admin first.', roles: DEALER_ADMIN },
    ],
  },
  dealer_branding: {
    page: 'Website Branding Studio',
    intro: { default: 'Design how your branded Door Builder looks, then save it.' },
    steps: [
      { title: 'Logos', text: 'Upload or replace your logo and choose Original, White or Black. Placement is Header or Hero, and Size sets how large it appears.', roles: DEALER_ADMIN },
      { title: 'Colors', text: 'Set your brand and accent colors for the Door Builder homepage.', roles: DEALER_ADMIN },
      { title: 'Typography', text: 'Choose the heading font your Door Builder uses.', roles: DEALER_ADMIN },
      { title: 'Website Preview', text: 'Switch between Desktop and Mobile, and between Draft (your unsaved edits) and Saved (what customers see now).', roles: DEALER_ADMIN },
      { title: 'Save Changes', text: 'Your edits stay a draft until you choose Save Changes. Discard Changes goes back to what is saved.', roles: DEALER_ADMIN },
    ],
  },
  dealer_settings: {
    page: 'Settings',
    intro: { default: 'Your sign-in and help for this Portal.' },
    steps: [
      { title: 'Password', text: 'Change the password you use to sign in. You stay signed in on this device.', roles: DEALER_ADMIN },
      { title: 'Help', text: 'Reopen the Portal tutorial any time from the Tutorial button on the Dashboard, or open the one for the page you are on.', roles: DEALER_ADMIN },
    ],
  },

  // ---------- Home Guard Admin Portal ----------
  admin_dealers: {
    page: 'Dealers',
    intro: { default: 'Every dealership with its own branded Door Builder and Visualizer.' },
    steps: [
      { title: 'Find a dealer', text: 'Filter by status and open any dealer to see its setup, branding, leads and settings.', roles: HGI_ALL },
      { title: 'Door Builder link', text: 'Each entry shows whether its Door Builder is branded, its link, and any pending URL request.', roles: HGI_ALL },
      { title: 'Export and Add Dealer', text: 'Export Dealers downloads the list as a spreadsheet. Add Dealer creates a new dealership record.', roles: HGI_ALL },
    ],
  },
  admin_dealer_add: {
    page: 'Add Dealer',
    intro: { default: 'Create a company record for the Home Guard dealer network.' },
    steps: [
      { title: 'Company details', text: 'Enter the dealership’s name, contact, website and address.', roles: HGI_ALL },
      { title: 'Save', text: 'Saving creates the dealer. You can then set up branding, leads and access from its page.', roles: HGI_ALL },
    ],
  },
  admin_dealer_overview: {
    page: 'Dealer overview',
    intro: { default: 'A dealer’s setup at a glance, with a shortcut to each screen.' },
    steps: [
      { title: 'Public Door Builder', text: 'See the dealer’s public link, open its Visualizer in a new tab, or copy the link.', roles: HGI_ALL },
      { title: 'Manage this dealer', text: 'One card per screen you can open: company profile, Branding Studio, leads and submissions, lead webhook and Visualizer URL.', roles: HGI_ALL },
      { title: 'Marketing Tools and CRM', text: 'Open the dealer’s banners, links and embed code, and its CRM connections and delivery history.', roles: ['super_admin'] },
      { title: 'Users and permissions', text: 'Open who can sign in for this dealer and their roles.', roles: BILLING },
      { title: 'Actions', text: 'Update Dealer edits company details. Actions also disables or re-enables the dealer, which asks you to confirm first.', roles: HGI_ALL },
    ],
  },
  admin_dealer_company: {
    page: 'Dealer company',
    intro: { default: 'The dealer’s company profile.' },
    steps: [
      { title: 'Company profile', text: 'Review the dealer’s name, contact, website and address.', roles: HGI_ALL },
      { title: 'Edit company details', text: 'Update Dealer changes these details. Save to keep them, or Cancel to leave unchanged.', roles: HGI_ALL },
    ],
  },
  admin_dealer_branding: {
    page: 'Dealer branding',
    intro: { default: 'Edit how this dealer’s Door Builder looks.' },
    steps: [
      { title: 'Logos', text: 'Upload or replace logos, choose Original, White or Black, and place the logo in the Header or Hero.', roles: HGI_ALL },
      { title: 'Colors and typography', text: 'Set brand and accent colors and the heading font.', roles: HGI_ALL },
      { title: 'Website Preview', text: 'Desktop and Mobile, Draft and Saved. Changes stay a draft until you choose Save Changes.', roles: HGI_ALL },
    ],
  },
  admin_dealer_leads: {
    page: 'Leads & Webhook',
    intro: { default: 'How this dealer’s leads are received.' },
    steps: [
      { title: 'Leads', text: 'Open the dealer’s leads in All Leads, already filtered to this dealership.', roles: HGI_ALL },
      { title: 'Lead webhook', text: 'Where new leads are sent for this dealer, with tests and delivery history.', roles: HGI_ALL },
    ],
  },
  admin_dealer_marketing: {
    page: 'Dealer marketing',
    intro: { default: 'Marketing tools for this dealer.' },
    steps: [
      { title: 'Marketing Tools', text: 'Banners, the Door Builder link and the embed code for the dealer’s website.', roles: ['super_admin'] },
    ],
  },
  admin_dealer_crm: {
    page: 'CRM integrations',
    intro: { default: 'Where this dealer’s leads can be sent.' },
    steps: [
      { title: 'CRM integrations', text: 'The dealer’s CRM connections and delivery history.', roles: ['super_admin'] },
    ],
  },
  admin_dealer_visualizer: {
    page: 'Visualizer URL',
    intro: { default: 'The address customers use for this dealer.' },
    steps: [
      { title: 'Visualizer URL', text: 'See the current address and any pending request for a new one.', roles: HGI_ALL },
      { title: 'Changing it', text: 'Edit the address from Update Dealer. Existing links should stay working, so change it carefully.', roles: HGI_ALL },
    ],
  },
  admin_dealer_access: {
    page: 'Dealer users and access',
    intro: { default: 'Who can sign in for this dealer.' },
    steps: [
      { title: 'Current users', text: 'Each person with access to this dealer and their role. Membership covers only this dealer.', roles: BILLING },
      { title: 'Add or remove a dealer user', text: 'Add Dealer User gives someone access to this dealer. Removing access asks you to confirm first.', roles: BILLING },
      { title: 'Set a password', text: 'Set a dealer user’s password. This asks you to confirm first.', roles: ['super_admin'] },
    ],
  },
  admin_leads: {
    page: 'All Leads',
    intro: { default: 'Customer inquiries sent directly to Home Guard or through any dealer.' },
    steps: [
      { title: 'Contacts and submissions', text: 'Each row is one contact at one dealership, shown once however many times they submitted. Open it to see every submission.', roles: HGI_ALL },
      { title: 'Search, Dealer, Status and Sort', text: 'Search by name, dealer, email, phone or ZIP, then narrow by dealer and status.', roles: HGI_ALL },
      { title: 'Export Submissions and Export Contacts', text: 'Export Submissions downloads one row per submission, repeats included. Export Contacts downloads one row per contact. Both follow your filters.', roles: HGI_ALL },
    ],
  },
  admin_marketing_banners: {
    page: 'Banner Library',
    intro: { default: 'The banner templates dealers use in Marketing Tools.' },
    steps: [
      { title: 'Templates', text: 'Upload a clean template for each banner. Dealers generate their own banners from these and cannot change them.', roles: HGI_ALL },
      { title: 'Logo region', text: 'Set where the dealer’s logo goes on each template. Changes apply to every dealer’s banner from that template.', roles: HGI_ALL },
    ],
  },
  admin_ai_usage: {
    page: 'AI Usage',
    intro: { default: 'How the Door Builder Visualizer uses AI.' },
    steps: [
      { title: 'Usage', text: 'See successful visualizations, usage over time and which dealers generate them.', roles: HGI_ALL },
      { title: 'Issues', text: 'Review visualizer failures and unresolved issues that need attention.', roles: HGI_ALL },
      { title: 'Provider activity and cost', text: 'The internal billing view adds provider activity, cost and sync checks.', roles: ['billing_admin'] },
    ],
  },
  admin_billing: {
    page: 'Billing',
    intro: { default: 'Review AI usage charges and invoices.' },
    steps: [
      { title: 'Charges and balance', text: 'Current month AI Usage Charges, the outstanding balance, the most recent invoice and the next billing date. Periods use UTC.', roles: BILLING },
      { title: 'Invoices and refresh', text: 'Review the invoice history, switch billing account when there is more than one, and Refresh to reload.', roles: BILLING },
    ],
  },
  admin_billing_access: {
    page: 'Billing Access',
    intro: { default: 'Who can see billing.' },
    steps: [
      { title: 'Billing viewers', text: 'Invite viewers to an account’s client-safe billing pages, and remove their access.', roles: BILLING },
      { title: 'Portal administrators', text: 'Choose who can administer billing and Portal access.', roles: ['super_admin'] },
      { title: 'Refresh access', text: 'Refresh to reload the current list.', roles: BILLING },
    ],
  },
  admin_inventory: {
    page: 'Inventory',
    intro: { default: 'The door catalog the Door Builder uses.' },
    steps: [
      { title: 'Catalog revision', text: 'The current Door Builder catalog revision and its status.', roles: HGI_ALL },
      { title: 'Categories', text: 'Open each inventory category, or Door Styles, to review what is in the catalog.', roles: HGI_ALL },
      { title: 'Review Changes', text: 'Review pending changes before they are published.', roles: HGI_ALL },
    ],
  },
  admin_inventory_category: {
    page: 'Inventory category',
    intro: { default: 'The items in one catalog category.' },
    steps: [
      { title: 'Read-only for now', text: 'Managing this category is coming in a later phase. This page does not change catalog records.', roles: HGI_ALL },
      { title: 'Back to Inventory', text: 'Return to Inventory to open another category.', roles: HGI_ALL },
    ],
  },
  admin_inventory_review: {
    page: 'Review changes',
    intro: { default: 'Check catalog changes before they go live.' },
    steps: [
      { title: 'Publication checks', text: 'The current draft is checked first. Publishing is available only when there are changes and no errors.', roles: HGI_ALL },
      { title: 'Review a door style', text: 'Open a changed style to see what is different.', roles: HGI_ALL },
      { title: 'Review changes, then publish', text: 'Review changes asks you to confirm before it publishes the catalog. Publication history lists past releases.', roles: HGI_ALL },
    ],
  },
  admin_door_styles: {
    page: 'Door Styles',
    intro: { default: 'Imported door styles and their compatibility.' },
    steps: [
      { title: 'Search and filter', text: 'Search by name, code, material or series, and filter by availability.', roles: HGI_ALL },
      { title: 'Open a style', text: 'Each card shows variants, materials and asset coverage. Open one to edit its basic information, thumbnail and availability.', roles: HGI_ALL },
    ],
  },
  admin_door_style: {
    page: 'Door style',
    intro: { default: 'Edit one door style.' },
    steps: [
      { title: 'Basic information', text: 'Name and description shown in the Door Builder.', roles: HGI_ALL },
      { title: 'Thumbnail and availability', text: 'Choose the thumbnail and where the style is available. Save keeps your changes.', roles: HGI_ALL },
    ],
  },
  admin_users: {
    page: 'User Management',
    intro: { default: 'Invite and manage Home Guard Industries team members.' },
    steps: [
      { title: 'Your team', text: 'The summary and table show every internal user, their role, status and last activity.', roles: ['super_admin'] },
      { title: 'Invite User', text: 'Invite someone as a Super Admin, Billing Admin or HGI Representative. The default is HGI Representative.', roles: ['super_admin'] },
      { title: 'Manage', text: 'Open a person to change their role, disable, reactivate or remove access. Each asks you to confirm, and you cannot change your own access.', roles: ['super_admin'] },
    ],
  },
  admin_settings: {
    page: 'Settings',
    intro: { default: 'Home Guard’s own company information and branding.' },
    steps: [
      { title: 'Company Information', text: 'The company details shown across the Portal.', roles: HGI_ALL },
      { title: 'Home Guard Logos and Brand Colors', text: 'Upload the primary and light logos and set the brand colors.', roles: HGI_ALL },
      { title: 'Save Changes', text: 'Changes stay unsaved until you choose Save Changes.', roles: HGI_ALL },
    ],
  },
}

const DEALER_SECTIONS: Record<string, PageKey> = {
  '': 'admin_dealer_overview',
  company: 'admin_dealer_company',
  'company/edit': 'admin_dealer_company',
  branding: 'admin_dealer_branding',
  leads: 'admin_dealer_leads',
  marketing: 'admin_dealer_marketing',
  crm: 'admin_dealer_crm',
  visualizer: 'admin_dealer_visualizer',
  access: 'admin_dealer_access',
}

const trim = (pathname: string) => pathname.replace(/\/+$/, '') || '/'

/** Routes the Team Management tab could use, whichever way the other team builds it. */
export const TEAM_TAB_PATHS = ['/company/team', '/company/team-management', '/company/users'] as const

/** The page a URL belongs to, or null when no tutorial is registered for it (the Dashboards open the welcome tour instead). */
export function pageKeyFor(pathname: string, search = '', hash = ''): PageKey | null {
  const path = trim(pathname)
  const tab = new URLSearchParams(search).get('tab')?.toLowerCase() ?? ''
  const anchor = hash.replace(/^#/, '').toLowerCase()
  if (path === '/leads' || path.startsWith('/leads/')) return 'dealer_leads'
  if (path === '/marketing') return 'dealer_marketing'
  if ((TEAM_TAB_PATHS as readonly string[]).includes(path)) return 'dealer_team'
  if (path === '/company') return /^(team|team-management|users)$/.test(tab) || /^(team|team-management)$/.test(anchor) ? 'dealer_team' : 'dealer_company'
  if (path === '/company/branding') return 'dealer_branding'
  if (path === '/settings') return 'dealer_settings'
  if (path === '/admin/dealers') return 'admin_dealers'
  if (path === '/admin/dealers/new') return 'admin_dealer_add'
  const dealer = /^\/admin\/dealers\/[^/]+(?:\/(.*))?$/.exec(path)
  if (dealer) return DEALER_SECTIONS[dealer[1] ?? ''] ?? 'admin_dealer_overview'
  if (path === '/admin/leads' || path.startsWith('/admin/leads/')) return 'admin_leads'
  if (path === '/admin/marketing-banners') return 'admin_marketing_banners'
  if (path === '/admin/ai-usage') return 'admin_ai_usage'
  if (path === '/admin/billing') return 'admin_billing'
  if (path === '/admin/billing/access') return 'admin_billing_access'
  if (path === '/admin/inventory') return 'admin_inventory'
  if (path === '/admin/inventory/review') return 'admin_inventory_review'
  if (path === '/admin/inventory/door-styles') return 'admin_door_styles'
  if (/^\/admin\/inventory\/door-styles\/[^/]+$/.test(path)) return 'admin_door_style'
  if (/^\/admin\/inventory\/[^/]+$/.test(path)) return 'admin_inventory_category'
  if (path === '/admin/users') return 'admin_users'
  if (path === '/admin/settings') return 'admin_settings'
  return null
}

export type PageTutorialContent = { key: PageKey; page: string; intro: string; steps: readonly PageTutorialStep[] }

/** The walkthrough for this page and role: only steps the role is meant to see. Null when the role has none (the button then is not shown). */
export function pageTutorialFor(role: TutorialRole, pathname: string, search = '', hash = '', context: PageTutorialContext = {}): PageTutorialContent | null {
  let key = pageKeyFor(pathname, search, hash)
  if (key === 'dealer_company' && context.teamTabActive) key = 'dealer_team'
  if (!key) return null
  const entry = PAGE_TUTORIALS[key]
  const steps = entry.steps.filter((step) => step.roles.includes(role) && (!step.needsTeamTab || context.hasTeamTab))
  if (steps.length === 0) return null
  return { key, page: entry.page, intro: entry.intro[role] ?? entry.intro.default, steps }
}
