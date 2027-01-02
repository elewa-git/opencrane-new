/** @file Save a refusal for the same hosted tool registration the worker reviewed. */
import { envelope } from '@opencrane/event-store/model-event';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

import { AppendStatus } from '@opencrane/event-store-receipts';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';

import { startupContractRejection, startupRegistrationSchema } from './startup-credentials.ts';

/** Record a startup refusal only if this registration is still current. */
async function reviewHostedRegistration(store: EventStore, silo: string, serverId: string,
  row: StoredEvent)
{
  const registration = startupRegistrationSchema.parse(row.event.data);
  // Leave new credential-free requests checking until image admission is available.
  if (registration.installation !== undefined && registration.credentialContract === undefined)
    return;
  const reason = startupContractRejection(registration.locator, registration.credentialContract);
  // Leave compatible contracts for review without scheduling or releasing material.
  if (!reason)
    return;
  const event = envelope(silo, `mcp-${serverId}`, ToolRegistrationEventType.Rejected,
    { serverId, reason }, `${row.event.id}-discovery`);
  const result = await store.append({ event, expectedSequence: row.sequence });
  if (result.status !== AppendStatus.Appended && result.status !== AppendStatus.Conflict) {
    throw new Error('Discovery append unavailable');
  }
}

export { reviewHostedRegistration };
