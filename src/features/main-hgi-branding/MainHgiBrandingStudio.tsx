import { useEffect, useState } from 'react'
import { BrandingStudioPage } from '../../pages/BrandingStudioPage'
import { supabase } from '../../lib/supabase'
import type { AdminDealer } from '../../types/admin'
import { mainHgiBrandingReady, mainHgiDealer, type MainHgiSettingsRow } from './mainHgiBranding'

/**
 * Super Admin > Main HGI Branding Studio (sidebar, /admin/branding-studio). The dealer Branding Studio, unchanged, pointed at the
 * home_guard_settings row (mode "main"). Reads the saved row each time it opens, so a refresh shows what is live.
 * Only Super Admins reach this component (AdminLayout route + sidebar item); the database checks again.
 */
export function MainHgiBrandingStudio() {
  const [dealer, setDealer] = useState<AdminDealer | null>(null)
  const [ready, setReady] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    void (async () => {
      // select=* so the page still opens (read-only) before the branding columns exist.
      const { data, error: loadError } = await supabase.from('home_guard_settings').select('*').limit(1).single()
      if (!current) return
      if (loadError || !data) {
        setError('We could not load the main Door Builder branding. Please try again later.')
        return
      }
      const row = data as MainHgiSettingsRow
      setReady(mainHgiBrandingReady(row))
      setDealer(mainHgiDealer(row))
    })()
    return () => { current = false }
  }, [])

  if (error) return <div className="portal-alert" role="alert">{error}</div>
  if (!dealer) return <div className="data-state">Loading the Main HGI Branding Studio...</div>

  return (
    <section className="main-hgi-studio" aria-label="Main HGI Branding Studio">
      {ready ? null : (
        <p className="portal-alert" role="status">The main Door Builder branding needs a one-time database update before it can be saved. You can look around; nothing can be changed yet.</p>
      )}
      <BrandingStudioPage mode="main" dealer={dealer} canEditAppearance={ready} onDealerUpdated={setDealer} />
    </section>
  )
}
