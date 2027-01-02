/** @file Check current administrator access before reading or changing the allowed websites. */
import { randomUUID } from 'node:crypto';

import { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import { readBeforeDeadline } from '@opencrane/event-store/jetstream';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sha256HexOfJson } from '@opencrane/events-digest';
import {
  egressDomainsDataSchema, egressDomainsEvent, egressPolicySubject,
} from '@opencrane/events-egress/domains';
import { PrincipalKind } from '@opencrane/events-envelope';
import { readEgressDomains } from '@opencrane/isolation-network-egress/domains';
import { ProviderConflict } from '@opencrane/models-providers-registry';
import {
  activeMember, MemberAccessRefused, readActiveMember,
} from '@opencrane/people-access/member-authority';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { currentMembership } from '@opencrane/people-ownership/state';
import {
  egressDomainsCommandSchema,
  egressDomainsStateSchema,
} from '@opencrane/protocol-computers-destinations';
import { checkedWebsiteReply } from '@opencrane/protocol-computers-destinations/approval';
import type {
  CheckWebsitePermission, WebsitePermissionRequest,
} from '@opencrane/protocol-computers-destinations/approval.types';

import type { EgressDomainsCommand, EgressOptions } from './destinations.types.ts';

/** Bound the settings lookup before the shorter write check starts. */
const settingsHistoryWindowMs = 10_000;

/** Report a stale list or changed command without including the saved websites. */
const staleSettingsMessage = 'Conflict';

/** Refuse a permission check from a different customer installation. */
function requireSilo(options: EgressOptions)
{
  if (options.silo !== options.binding.silo) {
    throw new Error('Wrong silo');
  }
}

/** Show the last saved list only to a current owner or admin. */
export async function readDomains(options: EgressOptions, memberId: string)
{
  requireSilo(options);
  await readActiveMember(options.store, options.binding, memberId, RequiredMemberPermission.Admin);
  const deadline = performance.now() + settingsHistoryWindowMs;
  const policy = await readEgressDomains(options.store, options.silo, deadline);
  const settings = { domains: policy.domains, sequence: policy.sequence };
  return egressDomainsStateSchema.parse(settings);
}

/** Resolve an exact replay or a conflict before starting the final write deadline. */
async function prepareChange(options: EgressOptions, memberId: string, value: EgressDomainsCommand)
{
  requireSilo(options);
  const input = egressDomainsCommandSchema.parse(value);
  await readActiveMember(options.store, options.binding, memberId, RequiredMemberPermission.Admin);
  const deadline = performance.now() + settingsHistoryWindowMs;
  const current = await readEgressDomains(options.store, options.silo, deadline);
  // Check admin access before replay, then accept only the same caller and saved fields.
  if (current.saved?.event.commandId === input.commandId) {
    const saved = current.saved.event;
    const original = egressDomainsDataSchema.parse(saved.data);
    if (saved.principal?.id !== memberId || original.expectedSequence !== input.expectedSequence ||
        original.domains.length !== input.domains.length) {
      throw new ProviderConflict(staleSettingsMessage);
    }
    for (let index = 0; index < input.domains.length; index++) {
      if (original.domains[index] !== input.domains[index]) {
        throw new ProviderConflict(staleSettingsMessage);
      }
    }
    const savedList = { domains: current.domains, sequence: current.sequence };
    const replay = egressDomainsStateSchema.parse(savedList);
    return { input, deadline, replay };
  }
  if (current.sequence !== input.expectedSequence) {
    throw new ProviderConflict(staleSettingsMessage);
  }
  return { input, deadline, replay: undefined };
}

/** Preserve the exact member and ownership positions checked during the final write window. */
async function writeAuthority(options: EgressOptions, memberId: string, deadline: number)
{
  // Read saved settings first so slow history reads cannot use up the short final access check.
  const membership = await currentMembership(options.store, options.silo, memberId,
    undefined, deadline);
  const fresh = await ownershipWriteAccess(options.store, membership.positions);
  const authority = { requiredRole: RequiredMemberPermission.Admin, fresh, membership };
  await activeMember(options.store, options.binding, memberId, authority);
  return { fresh, positions: membership.positions };
}

/** Perform the single conditional append with the original access check and deadline. */
async function appendDomains(
  options: EgressOptions, memberId: string, input: EgressDomainsCommand,
  fresh: Awaited<ReturnType<typeof ownershipWriteAccess>>,
)
{
  const data = {
    domains: input.domains,
    expectedSequence: input.expectedSequence,
    changedBy: memberId,
  };
  const record = {
    subject: egressPolicySubject(options.silo),
    silo: options.silo,
    type: egressDomainsEvent.type,
    commandId: input.commandId,
    data,
    principal: { kind: PrincipalKind.Human, id: memberId },
  };
  const event = serverEvent(record);
  // Recheck access during the append so losing admin rights cannot save a new setting.
  const command = {
    event,
    expectedSequence: input.expectedSequence,
    checkAccess: fresh,
    deadline: fresh.deadline,
    historyChecked: true as const,
  };
  const result = await options.store.append(command);
  if (result.status !== AppendStatus.Appended) {
    throw new ProviderConflict(staleSettingsMessage);
  }
  return { domains: input.domains, sequence: result.sequence };
}

/** Check the saved revision and current admin rights before changing web access. */
export async function setDomains(options: EgressOptions, memberId: string,
  value: EgressDomainsCommand)
{
  const { input, deadline, replay } = await prepareChange(options, memberId, value);
  if (replay)
    return replay;

  const { fresh } = await writeAuthority(options, memberId, deadline);
  return appendDomains(options, memberId, input, fresh);
}

/** Keep the original deadline even if the permission check never replies. */
async function checkBeforeDeadline(
  options: EgressOptions, check: CheckWebsitePermission, request: WebsitePermissionRequest,
  deadline: number,
)
{
  const stop = new AbortController();
  const reference = { ...request };

  /** The operation receives only a copy of the reference and a cancellation signal. */
  function askGateway()
  {
    return check(reference, stop.signal);
  }

  try
  {
    const answer = await readBeforeDeadline(askGateway, deadline, undefined, options.store.clock);
    return checkedWebsiteReply(request, answer);
  }
  finally
  {
    stop.abort();
  }
}

/** Require the same saved authority on both sides of the Gateway before a write or replay. */
export async function setApprovedDomains(
  options: EgressOptions, memberId: string, value: EgressDomainsCommand,
  check: CheckWebsitePermission,
)
{
  const { input, deadline, replay } = await prepareChange(options, memberId, value);
  const command = [input.commandId, input.expectedSequence, input.domains];
  const changeDigest = sha256HexOfJson(command);
  const request = {
    nonce: randomUUID(), silo: options.silo, memberId, operation: egressDomainsEvent.type,
    changeDigest,
  };
  const { fresh, positions } = await writeAuthority(options, memberId, deadline);
  const answer = await checkBeforeDeadline(options, check, request, fresh.deadline);
  if (!answer.allowed)
    throw new MemberAccessRefused('Website permission refused');

  const confirmed = new Map(answer.positions);
  if (confirmed.size !== positions.size)
    throw new MemberAccessRefused('Incomplete website permission');
  for (const [subject, sequence] of positions)
  {
    if (confirmed.get(subject) !== sequence)
      throw new MemberAccessRefused('Website permission changed');
  }
  await fresh();
  if (replay)
    return replay;

  return appendDomains(options, memberId, input, fresh);
}
