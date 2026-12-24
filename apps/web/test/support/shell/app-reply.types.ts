import type { z } from 'zod';
import type { addonRequestsSchema } from '@opencrane/protocol/addon-requests';
import type { myToolsSchema } from '@opencrane/protocol/personal-connections';
import type { IntegrationsResponse } from '@opencrane/protocol-tools-register/types';
import type { egressDomainsStateSchema } from '@opencrane/protocol-computers-destinations';
import type { AccountResponse } from '@opencrane/protocol-people-members/types';
import type { groupsResponseSchema } from '@opencrane/protocol-people-groups';
import type { ToolAccessExplanation } from '@opencrane/protocol-people-inventory/types';

/** Distinguish the pages' saved data from the exact failures the app shell must display. */
export type AppReply =
  | AccountResponse
  | IntegrationsResponse
  | ToolAccessExplanation
  | z.output<typeof egressDomainsStateSchema>
  | z.output<typeof groupsResponseSchema>
  | z.output<typeof addonRequestsSchema>
  | z.output<typeof myToolsSchema>
  | { status: 'unavailable' }
  | { status: 'refused' }
  | { status: 'refused'; reason: 'admin_required'; requiredRole: 'Owner or Admin' }
  | { error: 'unavailable' }
  | { checkedAt: 'invalid' }
  | Record<string, never>;
