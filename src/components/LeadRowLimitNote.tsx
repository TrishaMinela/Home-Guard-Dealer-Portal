import { LEAD_QUERY_ROW_LIMIT, leadTotalsMayBeIncomplete } from '../utils/leadContacts'

// Shown only once the lead list reaches the per-request row limit.
export function LeadRowLimitNote({ loadedSubmissions }: { loadedSubmissions: number }) {
  if (!leadTotalsMayBeIncomplete(loadedSubmissions)) return null
  return (
    <p className="lead-row-limit-note" role="note">
      Showing the newest {new Intl.NumberFormat().format(LEAD_QUERY_ROW_LIMIT)} submissions. Older submissions are not included in these totals yet.
    </p>
  )
}
