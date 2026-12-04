import { useEffect, useState, type FormEvent } from 'react'
import { NavLink } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import type { HomeGuardSettings, HomeGuardSettingsForm } from '../types/settings'
import { PageTitleRow } from '../components/ui'
import { MainHgiBrandingStudio } from '../features/main-hgi-branding/MainHgiBrandingStudio'
import '../styles/mainHgiBranding.css'

// Company Information only. The logos and colors on this row are the Main HGI Door Builder branding and are edited in
// the Main HGI Branding Studio tab (Super Admins only, through update_main_hgi_branding).
const settingsColumns = 'id, company_name, email, phone, website, address, city, state, zip, created_at, updated_at'

function toForm(settings: HomeGuardSettings): HomeGuardSettingsForm {
  return {
    companyName: settings.company_name,
    email: settings.email ?? '',
    phone: settings.phone ?? '',
    website: settings.website ?? '',
    address: settings.address ?? '',
    city: settings.city ?? '',
    state: settings.state ?? '',
    zip: settings.zip ?? '',
  }
}

function optionalValue(value: string) {
  return value.trim() || null
}

export type AdminSettingsTab = 'company' | 'main-hgi-branding'

/** Super Admin > Settings. Tabs: Company Information (every Home Guard admin) and Main HGI Branding Studio (Super Admins). */
export function AdminSettingsPage({ tab = 'company', isSuperAdmin = false }: { tab?: AdminSettingsTab; isSuperAdmin?: boolean }) {
  const showStudio = tab === 'main-hgi-branding' && isSuperAdmin
  return (
    <div className={`page-content admin-settings${showStudio ? ' admin-settings--studio' : ''}`}>
      <header className="page-header admin-page-header">
        <p className="eyebrow">Home Guard Industries</p>
        <PageTitleRow><h1>Home Guard Settings</h1></PageTitleRow>
        <p>{showStudio ? 'Brand the main Home Guard Door Builder. Dealer links keep their own branding.' : 'Manage the global company profile used across Home Guard products.'}</p>
      </header>
      {isSuperAdmin ? (
        <nav className="settings-tabs" aria-label="Settings sections">
          <NavLink end to="/admin/settings" className={({ isActive }) => `settings-tabs__tab${isActive ? ' is-active' : ''}`}>Company Information</NavLink>
          <NavLink to="/admin/settings/main-hgi-branding" className={({ isActive }) => `settings-tabs__tab${isActive ? ' is-active' : ''}`}>Main HGI Branding Studio</NavLink>
        </nav>
      ) : null}
      {showStudio ? <MainHgiBrandingStudio /> : <CompanyInformationForm />}
    </div>
  )
}

function CompanyInformationForm() {
  const [settings, setSettings] = useState<HomeGuardSettings | null>(null)
  const [form, setForm] = useState<HomeGuardSettingsForm | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let isCurrent = true

    async function loadSettings() {
      const { data, error: loadError } = await supabase
        .from('home_guard_settings')
        .select(settingsColumns)
        .limit(1)
        .single()

      if (!isCurrent) return

      if (loadError) {
        console.error('Failed to load Home Guard settings.', loadError)
        setError('We could not load Home Guard settings. Please try again later.')
      } else {
        const loadedSettings = data as HomeGuardSettings
        setSettings(loadedSettings)
        setForm(toForm(loadedSettings))
      }
      setIsLoading(false)
    }

    void loadSettings()
    return () => { isCurrent = false }
  }, [])

  function updateField(field: keyof HomeGuardSettingsForm, value: string) {
    setForm((current) => current ? { ...current, [field]: value } : current)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings || !form) return

    setError('')
    setMessage('')
    setIsSaving(true)

    const { data, error: updateError } = await supabase
      .from('home_guard_settings')
      .update({
        company_name: form.companyName.trim(),
        email: optionalValue(form.email),
        phone: optionalValue(form.phone),
        website: optionalValue(form.website),
        address: optionalValue(form.address),
        city: optionalValue(form.city),
        state: optionalValue(form.state),
        zip: optionalValue(form.zip),
        updated_at: new Date().toISOString(),
      })
      .eq('id', settings.id)
      .select(settingsColumns)
      .single()

    if (updateError) {
      console.error('Failed to update Home Guard settings.', updateError)
      setError('We could not save Home Guard settings. Please review the details and try again.')
    } else {
      const updatedSettings = data as HomeGuardSettings
      setSettings(updatedSettings)
      setForm(toForm(updatedSettings))
      setMessage('Home Guard settings saved successfully.')
    }
    setIsSaving(false)
  }

  if (isLoading) {
    return <div className="data-state">Loading Home Guard settings...</div>
  }

  if (!form || !settings) {
    return <div className="portal-alert" role="alert">{error || 'Home Guard settings are unavailable.'}</div>
  }

  return (
    <>
      {message && <div className="portal-alert portal-alert--success" role="status">{message}</div>}
      {error && <div className="portal-alert" role="alert">{error}</div>}

      <form className="settings-form" onSubmit={handleSubmit}>
        <section className="content-card settings-card">
          <div className="content-card__header"><p className="eyebrow">Company Information</p><h2>Company Information</h2></div>
          <div className="form-grid settings-card__body">
            <div className="filter-field form-field--wide"><label htmlFor="hg-company-name">Company Name *</label><input id="hg-company-name" value={form.companyName} onChange={(event) => updateField('companyName', event.target.value)} required /></div>
            <div className="filter-field"><label htmlFor="hg-email">Email</label><input id="hg-email" type="email" value={form.email} onChange={(event) => updateField('email', event.target.value)} /></div>
            <div className="filter-field"><label htmlFor="hg-phone">Phone</label><input id="hg-phone" type="tel" value={form.phone} onChange={(event) => updateField('phone', event.target.value)} /></div>
            <div className="filter-field"><label htmlFor="hg-website">Website</label><input id="hg-website" value={form.website} onChange={(event) => updateField('website', event.target.value)} /></div>
            <div className="filter-field form-field--wide"><label htmlFor="hg-address">Address</label><input id="hg-address" value={form.address} onChange={(event) => updateField('address', event.target.value)} /></div>
            <div className="filter-field"><label htmlFor="hg-city">City</label><input id="hg-city" value={form.city} onChange={(event) => updateField('city', event.target.value)} /></div>
            <div className="filter-field"><label htmlFor="hg-state">State</label><input id="hg-state" value={form.state} onChange={(event) => updateField('state', event.target.value)} /></div>
            <div className="filter-field"><label htmlFor="hg-zip">ZIP</label><input id="hg-zip" value={form.zip} onChange={(event) => updateField('zip', event.target.value)} /></div>
          </div>
        </section>

        <div className="settings-form__actions"><button className="button button--primary" type="submit" disabled={isSaving}>{isSaving ? 'Saving...' : 'Save Changes'}</button></div>
      </form>
    </>
  )
}
