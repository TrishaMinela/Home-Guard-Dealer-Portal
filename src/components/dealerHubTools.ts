import { dealerLeadsHref } from '../utils/dealerDirectory.js'
import { dealerSectionHref, visibleDealerDetailSections } from './dealerDetailSections.js'

export type HubTool = {
  id: string
  title: string
  description: string
  action: string
  to: string
}

/** What each existing dealer tab holds. Only tabs the signed-in admin can already open are listed. */
const tabTools: Record<string, { title: string; description: string; action: string }> = {
  'company-details': { title: 'Company profile', description: 'Contact details, address and website.', action: 'Open Company' },
  'branding-studio': { title: 'Branding Studio', description: 'Logos, where they appear, colors and typography.', action: 'Manage Branding' },
  'door-builder-lead-webhook': { title: 'Lead webhook', description: 'Where new leads are sent, tests and delivery history.', action: 'Open Webhook' },
  'marketing-tools': { title: 'Marketing Tools', description: 'Banners, the Door Builder link and embed code for the dealer’s website.', action: 'Open Marketing' },
  'crm-integrations': { title: 'CRM integrations', description: 'CRM connections and delivery history.', action: 'Open CRM' },
  'website-address': { title: 'Visualizer URL', description: 'The Door Builder address and any URL change request.', action: 'Open Visualizer URL' },
  'dealer-users': { title: 'Users and permissions', description: 'Who can sign in for this dealer, and their roles.', action: 'Manage Users' },
}

export function dealerHubTools(dealerId: string, access: { canManageDealerCredentials: boolean; canManageDealerUsers: boolean }): HubTool[] {
  const tools: HubTool[] = []
  for (const section of visibleDealerDetailSections(access)) {
    const tool = tabTools[section.id]
    if (!tool) continue
    tools.push({ id: section.id, ...tool, to: dealerSectionHref(dealerId, section.path) })
  }
  // Leads live on the existing All Leads page. It opens already filtered to this dealer.
  const leads: HubTool = {
    id: 'dealer-leads',
    title: 'Leads and submissions',
    description: 'Customer contacts and their Door Builder submissions for this dealer.',
    action: 'View Leads',
    to: dealerLeadsHref(dealerId),
  }
  const webhookAt = tools.findIndex((tool) => tool.id === 'door-builder-lead-webhook')
  tools.splice(webhookAt >= 0 ? webhookAt : tools.length, 0, leads)
  return tools
}
