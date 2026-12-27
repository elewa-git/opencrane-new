/**
 * @file Report what is known about one tool server for its administrator page.
 * Registration, tool publication, account needs and grants are separate facts. None proves that a
 * tool call will succeed.
 */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections-tools-policy';
import { readPublication } from '@opencrane/projections-tools-register/publication';
import { settingsAvailability } from '@opencrane/protocol-tools-register/availability';
import { integrationFactsSchema } from '@opencrane/protocol-tools-facts';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { loadToolAccess } from './access-reads.ts';

/** Accept only a valid tool server id from the web address. */
const parameters = z.strictObject({ serverId: recordIdSchema });
const registrationFields = parameters.strip();
const publicationFields = integrationFactsSchema.shape.availability.shape.publication.strip();
type Publication = z.infer<typeof integrationFactsSchema>['availability']['publication'];

/** Accept a registration only as the first event for this silo and server. */
async function registration(options: GroupOptions, serverId: string, deadline: number) {
  for await (const row of options.store.readStream(`mcp-${serverId}`, 1, deadline)) {
    if (row.event.silo !== options.silo || row.event.type !== 'mcp.server_registered' ||
        registrationFields.parse(row.event.data).serverId !== serverId) {
      return null;
    }
    return { status: 'registered', eventId: row.event.id,
      recordedAt: row.event.time, sequence: row.sequence };
  }
  return null;
}

/** Keep a saved account requirement separate from an actual connection check. */
function connected(policy: ToolPolicy) {
  let status = 'unknown';
  if (policy.accountMode === 'none') {
    status = 'no_account_required';
  } else if (policy.accountMode) {
    status = 'verification_unavailable';
  }
  return { status, accountMode: policy.accountMode, connectionId: policy.connectionId,
    checkedAt: policy.checkedAt };
}

/** Show the saved grant without returning the member’s display name. */
function savedGrant(row: Awaited<ReturnType<typeof loadToolAccess>>['grants'][number]) {
  return { granteeKind: row.granteeKind, granteeId: row.granteeId, state: row.state,
    eventId: row.eventId, eventTime: row.eventTime, sequence: row.sequence,
    membershipStatus: row.membershipStatus, projection: row.projection, iam: row.iam };
}

/** Require a matching gateway receipt before reporting the saved list as ready. */
async function publication(options: GroupOptions, serverId: string, policy: ToolPolicy) {
  const saved = await readPublication(options.db, options.silo, serverId);
  // Select only references and dates; never return a stored policy or diagnostic value.
  const selected = publicationFields.parse(saved);
  if (selected.status !== 'ready') {
    return selected;
  }
  const receipt = policy.configurationObservation;
  const acknowledged = { ...policy, published: true };
  if (!receipt || !isToolReviewCurrent(policy) || !isToolPolicyAvailable(acknowledged) ||
      selected.changeRef !== policy.publication?.commandId ||
      selected.generation !== receipt?.generation || selected.recordDigest !== receipt.recordDigest ||
      selected.observedAt !== receipt.observedAt) {
    return { ...selected, status: 'unknown' as const, stage: 'preparation' as const,
      reason: 'not_current' as const };
  }
  return selected;
}

/** Keep the saved access list separate from permission for a particular assistant. */
async function loadFacts(options: GroupOptions, serverId: string, deadline: number) {
  const installed = await registration(options, serverId, deadline);
  if (!installed) {
    return null;
  }
  const policy = await readToolPolicy(options.store, options.silo, serverId, deadline);
  const access = await loadToolAccess(options, serverId, deadline);
  const published: Publication = await publication(options, serverId, policy);
  const grants = access.grants.map(savedGrant);
  const acknowledged = { ...policy, published: published.status === 'ready' };
  const current = isToolReviewCurrent(policy) && isToolPolicyAvailable(acknowledged);
  const availability = settingsAvailability(current, policy.sequence);
  const response = { serverId, loadedAt: new Date().toISOString(), installed,
    connected: connected(policy),
    allowedFor: { basis: 'saved_grants', complete: access.complete, grantTotal: access.grantTotal,
      sequence: access.expectedSequence, projection: access.projection.content,
      iam: access.projection.iam, grants },
    availability: { ...availability,
      reviewRevision: policy.reviewRevision ?? null, checkedAt: policy.checkedAt,
      expiresAt: policy.expiresAt, publication: published } };
  return integrationFactsSchema.parse(response);
}

export { parameters, loadFacts };
