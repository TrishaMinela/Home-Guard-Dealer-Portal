import { PageTitleRow } from '../components/ui'
import { MainHgiBrandingStudio } from '../features/main-hgi-branding/MainHgiBrandingStudio'
import '../styles/mainHgiBranding.css'

/** Super Admin > Branding Studio (/admin/branding-studio), the Main HGI Door Builder branding. The route is Super Admin only; the database checks again. */
export function AdminBrandingStudioPage() {
  return (
    <div className="page-content admin-branding-studio">
      <header className="page-header admin-page-header">
        <p className="eyebrow">Home Guard Industries</p>
        <PageTitleRow><h1>Branding Studio</h1></PageTitleRow>
        <p>Brand the main Home Guard Door Builder. Dealer links keep their own branding.</p>
      </header>
      <MainHgiBrandingStudio />
    </div>
  )
}
