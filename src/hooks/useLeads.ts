import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import type { Lead, LeadDataState } from '../types/lead'
import { leadCursorOf, leadsAfterCursorFilter, loadAllPages, ROW_PAGE_SIZE, type LeadCursor } from '../utils/rowPages'

const LEAD_COLUMNS = 'id, submission_id, dealer_id, first_name, last_name, email, phone, address, city, state, zip, preferred_contact_method, project_timeline, comments, status, source, visualizer_url, utm_source, utm_medium, utm_campaign, utm_content, door_configuration, created_at, updated_at'

export function useLeads(dealerId: string): LeadDataState {
  const [leads, setLeads] = useState<Lead[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [incomplete, setIncomplete] = useState(false)

  useEffect(() => {
    let isCurrent = true

    async function loadLeads() {
      // Every page of this dealership's leads, newest first (see utils/rowPages.ts).
      const result = await loadAllPages<Lead, LeadCursor>((cursor) => {
        const query = supabase.from('leads').select(LEAD_COLUMNS).eq('dealer_id', dealerId)
        return (cursor ? query.or(leadsAfterCursorFilter(cursor)) : query)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(ROW_PAGE_SIZE)
      }, leadCursorOf, (lead) => lead.id)

      if (!isCurrent) return

      if (result.error) {
        console.error('Failed to load dealer leads from Supabase.', result.error)
        setError('We could not load your leads. Please try again later.')
        setLeads([])
        setIncomplete(false)
      } else {
        setLeads(result.rows)
        setIncomplete(!result.complete)
        setError('')
      }

      setIsLoading(false)
    }

    void loadLeads()

    return () => {
      isCurrent = false
    }
  }, [dealerId])

  return { leads, isLoading, error, incomplete }
}
