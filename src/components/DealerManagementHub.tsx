import { Link } from 'react-router-dom'
import { restrictedDealerSectionNotes } from './dealerDetailSections'
import { dealerHubTools } from './dealerHubTools'
import '../styles/dealersDirectory.css'

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m9 6 6 6-6 6" />
    </svg>
  )
}

export function DealerManagementHub({
  dealerId,
  canManageDealerCredentials,
  canManageDealerUsers,
}: {
  dealerId: string
  canManageDealerCredentials: boolean
  canManageDealerUsers: boolean
}) {
  const access = { canManageDealerCredentials, canManageDealerUsers }
  const tools = dealerHubTools(dealerId, access)
  const restricted = restrictedDealerSectionNotes(access)
  return (
    <section className="dd-hub" aria-labelledby="dd-hub-heading">
      <div className="dd-hub__head">
        <h2 id="dd-hub-heading">Manage this dealer</h2>
        <p>Portal records and settings for this dealership. Each opens inside the Portal.</p>
      </div>
      <ul className="dd-hub__list">
        {tools.map((tool) => (
          <li className="dd-hub__item" key={tool.id}>
            <Link className="dd-hub__link" to={tool.to}>{tool.title}</Link>
            <p className="dd-hub__desc">{tool.description}</p>
            <span className="dd-hub__action" aria-hidden="true">{tool.action}<Chevron /></span>
          </li>
        ))}
      </ul>
      {restricted.length > 0 && (
        <p className="dd-hub__locked">
          {restricted.map((note) => `${note.title} need${note.title.endsWith('s') ? '' : 's'} ${note.requiredRole}`).join('. ')}.
        </p>
      )}
    </section>
  )
}
