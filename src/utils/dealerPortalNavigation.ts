export type DealerPortalRole = 'dealer_admin' | 'member'

export type DealerNavItem = { label: string; path: string; icon: string; adminOnly: boolean }

/** Every Dealer Portal page in sidebar order. Dealer Members get only the items with adminOnly: false. */
export const DEALER_NAVIGATION: readonly DealerNavItem[] = [
  { label: 'Dashboard', path: '/dashboard', icon: 'grid', adminOnly: false },
  { label: 'Leads', path: '/leads', icon: 'users', adminOnly: false },
  { label: 'Marketing Tools', path: '/marketing', icon: 'megaphone', adminOnly: false },
  { label: 'Company Profile', path: '/company', icon: 'building', adminOnly: true },
  // Dealer Admins only, and the page lists this dealership alone. Dealer Members keep the pages they already have.
  { label: 'Media Library', path: '/media', icon: 'images', adminOnly: true },
  { label: 'Settings', path: '/settings', icon: 'settings', adminOnly: true },
]

/** Dealer admin and configuration screens. `/company` also covers `/company/branding` (Website Branding Studio). */
export const DEALER_ADMIN_ONLY_PATHS = ['/company', '/media', '/settings'] as const

/** Fail closed: anything other than an explicit Dealer Admin is treated as a Dealer Member. */
export function isDealerAdmin(role: string | null | undefined): role is 'dealer_admin' {
  return role === 'dealer_admin'
}

export function dealerNavigation(role: string | null | undefined): DealerNavItem[] {
  return DEALER_NAVIGATION.filter((item) => !item.adminOnly || isDealerAdmin(role))
}

export function dealerPathAllowed(role: string | null | undefined, pathname: string): boolean {
  if (isDealerAdmin(role)) return true
  const path = pathname.replace(/\/+$/, '') || '/'
  return !DEALER_ADMIN_ONLY_PATHS.some((restricted) => path === restricted || path.startsWith(`${restricted}/`))
}
