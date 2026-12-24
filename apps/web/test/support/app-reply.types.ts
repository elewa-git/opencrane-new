import type { z } from 'zod';
import type {
  AccountResponse, addonRequestsSchema, IntegrationsResponse, myToolsSchema, ToolAccessExplanation,
} from '@opencrane/protocol';

/** Distinguish the pages' saved data from the exact failures the app shell must display. */
export type AppReply =
  | AccountResponse
  | IntegrationsResponse
  | ToolAccessExplanation
  | z.output<typeof addonRequestsSchema>
  | z.output<typeof myToolsSchema>
  | { status: 'unavailable' }
  | { status: 'refused' }
  | { status: 'refused'; reason: 'admin_required'; requiredRole: 'Owner or Admin' }
  | { error: 'unavailable' }
  | { checkedAt: 'invalid' }
  | Record<string, never>;
