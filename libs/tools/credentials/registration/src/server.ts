/** @file Check a tool server's registration and review before a profile can use its address. */
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { toolPolicyExpiryMs, toolPolicyFromRows } from '@opencrane/tools-review/choices';

/** Accept a profile only for a member or a company with a registered account. */
type ProfileAccountMode = typeof ToolAccountMode.Personal | typeof ToolAccountMode.Company;

/** Represent a stream that has no registration or no review. */
const emptyStream = 0;

const endpointFields = { kind: z.literal(ToolServerSource.Remote), locator: z.string() };
const endpointSchema = z.object(endpointFields);

/** Identify the record that supplies the address independently of discovery and review. */
function registered(row: StoredEvent)
{
  return row.event.type === ToolRegistrationEventType.Registered;
}

/** Use the last registration for both the digest and the identity tool destination. */
export function latestRegistration(rows: StoredEvent[])
{
  return rows.findLast(registered);
}

/** A later inspection of the same tool list does not replace the reviewed catalogue. */
function replacesCatalogue(row: StoredEvent)
{
  return registered(row) ||
    row.event.type === ToolDiscoveryEventType.Discovered ||
    row.event.type === ToolDiscoveryEventType.ToolsChanged;
}

/** Require a published review of the current installation before saving a connection. */
export function connectionServer(
  rows: StoredEvent[],
  connectionId: string,
  accountMode: ProfileAccountMode = ToolAccountMode.Personal,
)
{
  const policy = toolPolicyFromRows(rows);
  const registration = latestRegistration(rows);
  const catalogue = rows.findLast(replacesCatalogue);
  const endpointDigest = connectionEndpointDigest(registration);
  const reviewed = policy.reviewRevision ?? emptyStream;
  const lastChange = catalogue?.sequence ?? emptyStream;
  const available = policy.published && policy.accountMode === accountMode &&
    policy.connectionId === connectionId && reviewed > lastChange && endpointDigest !== undefined;

  return {
    available,
    endpointDigest,
    sequence: policy.sequence,
    policyRevision: policy.policyRevision,
    registrationRevision: registration?.sequence,
    connectionId: policy.connectionId,
    expiresAt: toolPolicyExpiryMs(policy.expiresAt),
  };
}

/** Bind a connection review to the exact registered address without disclosing the address. */
export function connectionEndpointDigest(registration: StoredEvent | undefined)
{
  const remote = endpointSchema.safeParse(registration?.event.data);
  if (!remote.success)
    return undefined;
  return sha256HexOfJson(remote.data.locator);
}
