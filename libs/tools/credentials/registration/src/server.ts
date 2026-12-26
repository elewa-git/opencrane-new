/** @file Check a tool server's registration and review before a profile can use its address. */
import { sha256HexOfJson } from '@opencrane/events-digest';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { toolPolicyFromRows, toolPolicyExpiryMs } from '@opencrane/tools-review/choices';

/** Accept a profile only for a member or a company with a registered account. */
type ProfileAccountMode = typeof ToolAccountMode.Personal | typeof ToolAccountMode.Company;

/** Require an accepted review of the latest catalogue before saving a connection. */
export function connectionServer(rows: StoredEvent[], connectionId: string,
  accountMode: ProfileAccountMode = 'personal') {
  const policy = toolPolicyFromRows(rows);
  function registered(row: StoredEvent) {
    return row.event.type === 'mcp.server_registered';
  }
  function replacesCatalogue(row: StoredEvent) {
    const types = ['mcp.server_registered', 'mcp.server_discovered', 'mcp.tools_changed'];
    return types.includes(row.event.type);
  }
  const registration = rows.findLast(registered);
  const catalogue = rows.findLast(replacesCatalogue);
  const endpointDigest = connectionEndpointDigest(registration);
  const available = policy.published && policy.accountMode === accountMode &&
    policy.connectionId === connectionId &&
    (policy.reviewRevision ?? 0) > (catalogue?.sequence ?? 0) && endpointDigest !== undefined;
  return { available, endpointDigest, sequence: policy.sequence,
    policyRevision: policy.policyRevision,
    registrationRevision: registration?.sequence, connectionId: policy.connectionId,
    expiresAt: toolPolicyExpiryMs(policy.expiresAt) };
}

/** Bind a connection review to the registered remote address without disclosing the address. */
export function connectionEndpointDigest(registration: StoredEvent | undefined) {
  const endpoint = z.object({ kind: z.literal('remote'), locator: z.string() });
  const remote = endpoint.safeParse(registration?.event.data);
  if (remote.success) return sha256HexOfJson(remote.data.locator);
  return undefined;
}
