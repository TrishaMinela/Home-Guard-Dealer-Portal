// Leads are loaded page by page until the last page (utils/rowPages.ts), so this note only
// appears if loading stopped early at the safety stop.
export function LeadRowLimitNote({ incomplete }: { incomplete: boolean }) {
  if (!incomplete) return null
  return (
    <p className="lead-row-limit-note" role="note">
      Not every submission could be loaded, so these totals may be incomplete. Refresh the page to try again.
    </p>
  )
}
