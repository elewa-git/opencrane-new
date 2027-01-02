/** @file Save remote tool registrations and read their latest discovery or startup outcome. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256Hex } from '@opencrane/events-digest';
import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';
import { remoteEndpoint } from '@opencrane/isolation-network-addresses';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import {
  mcpServerRegisteredDataSchema,
  ToolRegistrationEventType,
} from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import {
  hostedCredentialContractSchema, startupRefusalSchema,
} from '@opencrane/events-tools-credentials/startup';
import { CredentialMode, StartupRefusal } from '@opencrane/events-tools-credentials/values';

import { startupContractRejection, startupRegistrationSchema } from '@opencrane/tools-credentials-startup/registration';

const registrationSchema = startupRegistrationSchema.extend({ kind: z.string() });

/** Give the same remote address one identity within this silo. */
export function remoteReference(silo: string, locator: string) {
  const url = remoteEndpoint(locator);
  const serverId = sha256Hex(`${silo}\n${url.href}`);
  return { serverId, changeRef: `chg_${serverId}`, locator: url.href };
}

/** Keep a stable change reference when two administrators register the same service. */
export async function registerRemote(store: EventStore, silo: string, memberId: string, raw: unknown) {
  const input = z.object({ locator: z.string().max(2048) }).strict().parse(raw);
  const { serverId, changeRef, locator } = remoteReference(silo, input.locator);
  const registration = { serverId, kind: ToolServerSource.Remote, locator, registeredBy: memberId };
  const data = mcpServerRegisteredDataSchema.parse(registration);
  const rows = await history(store, `mcp-${serverId}`, silo);
  if (!rows.length) {
    // Different admins share the source reference, but not JetStream message-id deduplication.
    const saved = envelope(silo, `mcp-${serverId}`, ToolRegistrationEventType.Registered, data, changeRef);
    const event = serverEvent({ ...saved,
      id: randomUUID(), principal: { kind: 'human' as const, id: memberId } });
    const result = await store.append({ event, expectedSequence: 0 });
    if (result.status !== 'appended' && result.status !== 'conflict') throw new Error('Registration unavailable');
  }
  return { serverId, changeRef };
}

/** Show only discovery results that apply to the latest registration. */
export async function discoveryStatus(store: EventStore, silo: string, serverId: string) {
  const rows = await history(store, `mcp-${serverId}`, silo);
  const registration = rows.findLast(isRegistration);
  if (!registration) return null;
  let last = rows.findLast(isDiscoveryOutcome);
  if (last && last.sequence < registration.sequence) last = undefined;
  const registered = registrationSchema.parse(registration.event.data);
  if (registered.kind === 'hosted') {
    if (registered.installation !== undefined && registered.credentialContract === undefined) {
      return { serverId, changeRef: `chg_${registration.event.commandId}`, state: 'checking',
        reason: undefined, inventory: undefined };
    }
    // Keep a saved startup refusal closed even if a later discovery claims success.
    const startupRefusal = rows.findLast(isStartupRefusal);
    if (startupRefusal && startupRefusal.sequence > registration.sequence) {
      last = startupRefusal;
    }
    const status = hostedDiscoveryStatus(registered.locator, registered.credentialContract, last);
    return { serverId, changeRef: registration.event.commandId, ...status };
  }
  return { serverId, changeRef: registration.event.commandId, ...remoteDiscoveryStatus(last) };
}

/** Find the registration that started the current review. */
function isRegistration(row: StoredEvent) {
  return row.event.type === ToolRegistrationEventType.Registered;
}

/** Consider a refusal as well as a successful reply. */
function isDiscoveryOutcome(row: StoredEvent) {
  return row.event.type === ToolDiscoveryEventType.Discovered ||
    row.event.type === 'mcp.server_rejected';
}

/** Keep a rejected startup contract closed even after a later discovery reply. */
function isStartupRefusal(row: StoredEvent) {
  if (row.event.type !== 'mcp.server_rejected') return false;
  const data = z.object({ reason: z.string() }).parse(row.event.data);
  const refusal = startupRefusalSchema.safeParse(data.reason);
  return refusal.success;
}

/** Check the startup requirements before offering the administrator a next step. */
function hostedDiscoveryStatus(locator: string, contract: z.JSONType | undefined, last?: StoredEvent)
{
  const declared = hostedCredentialContractSchema.safeParse(contract);
  if (declared.success && declared.data.credentialMode === CredentialMode.PerCall) {
    return remoteDiscoveryStatus(last);
  }
  // Keep completed per-call reviews readable when older registrations lack a contract.
  if (contract === undefined && last?.event.type === ToolDiscoveryEventType.Discovered) {
    return remoteDiscoveryStatus(last);
  }
  const refusal = startupContractRejection(locator, contract);
  if (refusal) return { state: 'failed', reason: refusal, inventory: undefined };
  if (last?.event.type === 'mcp.server_rejected') {
    const data = z.object({ reason: z.string() }).parse(last.event.data);
    // Refuse an older discovery request for credentials rather than offering Connect.
    const reason = data.reason === 'connection_required' ? StartupRefusal.Unverified : data.reason;
    return { state: 'failed', reason, inventory: undefined };
  }
  return { state: 'needs_input', reason: 'pending_review', inventory: undefined };
}

/** Identify registrations waiting for sign-in or review, including older event formats. */
function remoteDiscoveryStatus(last?: StoredEvent) {
  const data = z.record(z.string(), z.unknown()).parse(last?.event.data ?? {});
  let state = 'checking';
  // Older registrations recorded one reason for both sign-in and refusal.
  const needsAccess = data['reason'] === 'discovery_sign_in' || data['reason'] === 'connection_required';
  if (last?.event.type === ToolDiscoveryEventType.Discovered || needsAccess) {
    state = 'needs_input';
  } else if (last) {
    state = 'failed';
  }
  return { state, reason: data['reason'] ?? (last ? 'pending_review' : undefined),
    inventory: last?.event.type === ToolDiscoveryEventType.Discovered ? data : undefined };
}
