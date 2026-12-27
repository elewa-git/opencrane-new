/** @file Connect the website permission operations only for tests on a disposable silo. */
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';

import { websitePermission } from '../../../apps/agent-gateway/src/permissions/websites.ts';
import { websiteApproval } from '../../../apps/approver/src/permissions/websites.ts';

/** Give each test listener its own Gateway and Approver with access to the shared policy history. */
export function testWebsitePermission(store: EventStore, binding: Binding)
{
  const approve = websiteApproval(store, binding);
  return websitePermission(binding.silo, approve);
}
