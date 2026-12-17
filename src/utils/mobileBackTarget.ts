// Use parent routes for direct links and refreshes too. Never send a user out of
// the portal or back to a sign-in screen via the browser history stack.
export function mobileBackTarget(pathname: string, canViewBilling = false) {
  const path = pathname.replace(/\/+$/, '')
  if (!path || path === '/dashboard' || path === '/admin') return null
  if (path.startsWith('/company/')) return '/company'
  if (path.startsWith('/leads/')) return '/leads'
  if (!path.startsWith('/admin/')) return '/dashboard'
  if (path.startsWith('/admin/leads/')) return '/admin/leads'
  if (path === '/admin/billing/access' && canViewBilling) return '/admin/billing'
  if (path.startsWith('/admin/inventory/door-styles/')) return '/admin/inventory/door-styles'
  if (path.startsWith('/admin/inventory/')) return '/admin/inventory'
  const dealer = path.match(/^\/admin\/dealers\/([^/]+)(?:\/(.+))?$/)
  if (dealer) {
    const [, id, section] = dealer
    if (!section || id === 'new') return '/admin/dealers'
    const overview = '/admin/dealers/' + id
    if (section === 'company/edit') return overview + '/company'
    return overview + '#setup-checklist'
  }
  return '/admin'
}
