/**
 * Browser entry for the shared availability rules in shared/embedAvailability.ts.
 * The dev server proxies /api, so the page must not import that folder.
 */
export {
  AVAILABILITY_COPY,
  DOOR_BUILDER_PRODUCTION_ORIGIN,
  EMBED_SCRIPT_PATH,
  classifyEmbedAvailability,
  isEmbedAvailabilityState,
  isEmbedDealerSlug,
  unreachableProbe,
} from '../../../shared/embedAvailability.js'
export type { AvailabilityReport, EmbedAvailabilityState, HttpProbe } from '../../../shared/embedAvailability.js'
