import { useMemo, useState } from 'react'
import { VISUALIZER_BASE_URL } from '../config/visualizer'
import type { Lead } from '../types/lead'
import { formatPortalDateTime } from '../utils/dateTime'
import { leadConfigurationImages, safeHttpUrl } from '../utils/leadAssets'
import { asRecord, configurationTypeLabels, displayValue, lockOptionLabels, read, titleCase } from '../utils/leadConfiguration'
import { readQuoteContactConsent } from '../utils/quoteContactConsent'

const EUROTECH_DEALER_ID = 'f465dcd5-018b-4f48-a814-aa6072893144'

type LeadSubmissionDetailsProps = {
  lead: Lead
  dealerName: string
}

type DetailItem = { label: string; value: string }

function item(label: string, value: unknown, transform?: (value: string) => string): DetailItem | null {
  const displayed = displayValue(value)
  return displayed ? { label, value: transform ? transform(displayed) : displayed } : null
}

function DetailSection({ title, items }: { title: string; items: Array<DetailItem | null> }) {
  const visibleItems = items.filter((entry): entry is DetailItem => Boolean(entry))
  if (!visibleItems.length) return null

  return (
    <section className="lead-detail__section">
      <h3>{title}</h3>
      <dl className="lead-detail__grid">
        {visibleItems.map((entry) => (
          <div className="lead-detail__item" key={`${title}-${entry.label}`}>
            <dt>{entry.label}</dt>
            <dd>{entry.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function LeadSubmissionDetails({ lead, dealerName }: LeadSubmissionDetailsProps) {
  const snapshot = asRecord(lead.door_configuration)
  const quoteContact = lead.dealer_id === EUROTECH_DEALER_ID ? readQuoteContactConsent(lead.door_configuration) : null
  const configuration = asRecord(snapshot?.configuration)
  const visualizerUrl = safeHttpUrl(lead.visualizer_url)
  const images = useMemo(() => leadConfigurationImages(lead.door_configuration, VISUALIZER_BASE_URL), [lead.door_configuration])
  const [hiddenImages, setHiddenImages] = useState<string[]>([])
  const visibleImages = images.filter((image) => !hiddenImages.includes(image.url))

  const configurationItems = useMemo(() => {
    const configurationType = displayValue(read(
      configuration,
      ['doorConfigurationType'],
      ['configurationType'],
    )).toLowerCase()
    const lockOption = displayValue(read(
      configuration,
      ['doubleDoorLockPrep'],
      ['frenchDoorLockPrep'],
      ['savannahLockPrep'],
      ['lockOption'],
    ))
    return [
      item('Configuration type', configurationType, (value) => configurationTypeLabels[value] ?? titleCase(value)),
      item('Door line / material', read(configuration, ['doorLine'], ['material'], ['product', 'doorTypeLabel'], ['product', 'doorType'])),
      item('Product', read(configuration, ['product', 'name'], ['product', 'doorTypeLabel'], ['product', 'doorType'], ['productName'])),
      item('Door style', read(configuration, ['style', 'name'], ['doorStyle', 'name'], ['doorStyle'])),
      item('Door code', read(configuration, ['style', 'code'], ['doorCode'])),
      item('Grain', read(configuration, ['grain', 'name'], ['grain'])),
      item('Door finish', read(configuration, ['finish', 'name'], ['doorFinish'])),
      item('Finish type', read(configuration, ['doorFinishType'], ['finish', 'finishType']), titleCase),
      item('Finish color', read(configuration, ['doorFinishColor'], ['finish', 'color'], ['finish', 'name'])),
      item('Glass', read(configuration, ['mainDoorGlass', 'name'], ['glass', 'name'])),
      item('Glass coating', read(configuration, ['mainDoorGlass', 'glassCoating'], ['glass', 'glassCoating'], ['grid', 'glassCoating'], ['glassCoating'])),
      item('Glass frame color mode', read(configuration, ['glassFrameColorMode']), titleCase),
      item('Glass frame finish color', read(configuration, ['glassFrameFinishColor'])),
      item('Grid location', read(configuration, ['grid', 'gridLocation'])),
      item('Grid style', read(configuration, ['grid', 'gridStyle'])),
      item('Grid pattern', read(configuration, ['grid', 'gridPattern'])),
      item('Grid color', read(configuration, ['grid', 'gridColor'])),
      item('Grid width', read(configuration, ['grid', 'gridWidth'])),
      item('Hardware manufacturer', read(configuration, ['hardware', 'manufacturer'])),
      item('Hardware style', read(configuration, ['hardware', 'style'])),
      item('Hardware finish', read(configuration, ['hardware', 'finish'])),
      item('Hardware handing', read(configuration, ['hardware', 'handing'])),
      item('Door swing', read(configuration, ['doorSwing', 'name'], ['doorSwing'])),
      item('Jamb type', read(configuration, ['jambType']), titleCase),
      item('Jamb finish', read(configuration, ['jambFinishType']), titleCase),
      item('Jamb color', read(configuration, ['jambFinishColor'])),
      item('Sidelite placement', read(configuration, ['sideliteConfigurationLabel'], ['sidelitePlacement'], ['sidelites']), titleCase),
      item('Sidelite product', read(configuration, ['sideliteProduct', 'name'], ['sideliteSlab', 'name'], ['sideliteSlab'], ['sideliteConfigurationCode'])),
      item('Sidelite style', read(configuration, ['sideliteStyle', 'name'], ['sideliteStyle'])),
      item('Sidelite glass', read(configuration, ['sideliteGlass', 'name'], ['sideliteGlass', 'glass'])),
      item('Sidelite glass coating', read(configuration, ['sideliteGlass', 'glassCoating'])),
      item('Sidelite grid style', read(configuration, ['sideliteGlass', 'gridStyle'])),
      item('Sidelite grid pattern', read(configuration, ['sideliteGlass', 'gridPattern'])),
      item('Sidelite grid color', read(configuration, ['sideliteGlass', 'gridColor'])),
      item('Lock setup', lockOption, (value) => lockOptionLabels[value] ?? value),
      item('Hinge option', read(configuration, ['doorConfigurationProductOption', 'label'], ['frenchDoorHingeOption', 'label'], ['savannahHingeOption', 'label'], ['hingeOption', 'label'], ['hingeOption'])),
    ]
  }, [configuration])

  return (
    <div className="lead-submission-details">
      <DetailSection title="Customer" items={[
        item('Name', `${lead.first_name} ${lead.last_name}`.trim()),
        item('Email', lead.email),
        item('Phone', lead.phone),
        item('Address', lead.address),
        item('City', lead.city),
        item('State', lead.state),
        item('ZIP', lead.zip),
        item('Preferred contact method', lead.preferred_contact_method, titleCase),
        quoteContact ? item('Quote contact checkbox', `${quoteContact.status}. About this quote, not marketing.`) : null,
        quoteContact?.wording ? item('Quote contact wording', quoteContact.wording) : null,
        quoteContact?.recordedAt ? item('Quote contact recorded', formatPortalDateTime(quoteContact.recordedAt)) : null,
        item('Comments / notes', lead.comments),
      ]} />
      <DetailSection title="Lead" items={[
        item('Dealer', dealerName),
        item('Source', lead.source, titleCase),
        item('Status', lead.status, titleCase),
        item('Project timeline', lead.project_timeline),
        item('Date Entered', formatPortalDateTime(lead.created_at)),
        item('Submission ID', lead.submission_id),
        item('Lead record ID', lead.id),
        item('Configuration schema', snapshot?.schemaVersion ? `Version ${snapshot.schemaVersion}` : null),
      ]} />
      <DetailSection title="Attribution" items={[
        item('UTM source', lead.utm_source),
        item('UTM medium', lead.utm_medium),
        item('UTM campaign', lead.utm_campaign),
        item('UTM content', lead.utm_content),
      ]} />
      {configurationItems.some(Boolean) ? (
        <DetailSection title="Door Configuration" items={configurationItems} />
      ) : (
        <section className="lead-detail__section">
          <h3>Door Configuration</h3>
          <p className="lead-detail__empty">Configuration details are not available for this older lead.</p>
        </section>
      )}
      {visibleImages.length > 0 && (
        <section className="lead-detail__section">
          <h3>Selected Options</h3>
          <ul className="lead-option-images">
            {visibleImages.map((image) => (
              <li key={`${image.label}-${image.url}`}>
                <img
                  src={image.url}
                  alt={image.name ? `${image.label}: ${image.name}` : image.label}
                  loading="lazy"
                  onError={() => setHiddenImages((current) => current.includes(image.url) ? current : [...current, image.url])}
                />
                <span><strong>{image.label}</strong>{image.name && <> {image.name}</>}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {visualizerUrl && (
        <a className="button button--primary lead-detail__visualizer" href={visualizerUrl} target="_blank" rel="noreferrer">
          Open visualization
        </a>
      )}
    </div>
  )
}
