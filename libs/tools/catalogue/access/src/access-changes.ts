/** @file Check the tool and grant recipient before an administrator changes access. */
import { z } from 'zod';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ProviderConflict, ProviderRefused }
  from '@opencrane/models-providers-registry';
import { history } from '@opencrane/event-store/event-history';
import { modelAccessCommandSchema }
  from '@opencrane/protocol-models-access';
import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people-groups/options';
import { ChangeUnknown, TargetConflict } from '@opencrane/models-access/errors';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';

type AccessCommand = z.infer<typeof modelAccessCommandSchema>;

/** Keep grant checks tied to the last saved change in the tool's availability. */
const availabilityEvents = new Set<string>([
  ToolRegistrationEventType.Registered, ToolDiscoveryEventType.Discovered,
  ToolReviewEventType.Published, ToolRegistrationEventType.Rejected,
  ToolReviewEventType.Unpublished,
]);

/** Require the same principal, target and change before returning a saved result. */
function checkOriginal(saved: StoredEvent, event: EventEnvelope) {
  if (saved.event.silo !== event.silo || saved.event.subject !== event.subject ||
      saved.event.commandId !== event.commandId || saved.event.type !== event.type ||
      saved.event.principal?.kind !== 'human' || saved.event.principal.id !== event.principal?.id ||
      JSON.stringify(saved.event.data) !== JSON.stringify(event.data)) {
    throw new ProviderConflict();
  }
}

/** Try one conditional append and recheck authority before accepting its result. */
async function appendGrant(options: ModelAccessOptions, event: EventEnvelope,
  expectedSequence: number, deadline: number, confirm: () => Promise<void>) {
  let result;
  try {
    const command = { event, expectedSequence, historyChecked: true as const, deadline };
    result = await options.store.append(command);
  } catch {
    throw new ChangeUnknown();
  }
  if (result.status === 'rejected') throw new ProviderRefused();
  if (result.status !== 'appended' && result.status !== 'conflict') throw new ChangeUnknown();
  // A concurrent identical command may have saved the original. Never append a second time.
  let saved;
  try {
    if (result.status === 'appended') {
      saved = await readEventAt(options.store, event.subject, result.sequence, deadline);
    } else {
      // Stream positions use the global log. Unrelated events may occupy intervening positions.
      for await (const row of options.store.readStream(event.subject, expectedSequence + 1, deadline)) {
        saved = row;
        break;
      }
    }
    await confirm();
  } catch {
    throw new ChangeUnknown();
  }
  if (!saved) {
    if (result.status === 'conflict') throw new ProviderConflict();
    throw new ChangeUnknown();
  }
  checkOriginal(saved, event);
  return saved;
}

/** Read the tool and recipient before the short authority check starts. */
async function prepareTargets(options: ModelAccessOptions, input: AccessCommand,
  serverId: string, deadline: number) {
  const serverSubject = `mcp-${serverId}`;
  const server = await history(options.store, serverSubject, options.silo, deadline);
  const registered = server[0]?.event;
  const fields = z.record(z.string(), z.unknown()).parse(registered?.data ?? {});
  if (registered?.type !== ToolRegistrationEventType.Registered || fields['serverId'] !== serverId) {
    throw new ProviderConflict();
  }
  const positions = new Map([[serverSubject, server.at(-1)!.sequence]]);
  if (input.action === 'revoke') return positions;
  /** Ignore unrelated activity when checking whether the tool can receive a new grant. */
  function changesAvailability(row: StoredEvent) {
    return availabilityEvents.has(row.event.type);
  }
  const last = server.findLast(changesAvailability)!;
  const latestType = last.event.type;
  if (latestType === ToolRegistrationEventType.Rejected ||
      latestType === ToolReviewEventType.Unpublished) {
    throw new ProviderConflict();
  }
  const targetSubject = `${input.granteeKind}-${input.granteeId}`;
  const target: StoredEvent[] = [];
  for await (const row of options.store.readStream(targetSubject, 1, deadline)) {
    if (row.event.silo !== options.silo) throw new TargetConflict('target_unavailable');
    target.push(row);
    // Groups have no inactive state. Membership activity must not block their grants.
    if (input.granteeKind === 'team') break;
  }
  if (!activeTarget(target, input)) throw new TargetConflict('target_unavailable');
  if (input.granteeKind !== 'team') {
    positions.set(targetSubject, target.at(-1)!.sequence);
  }
  return positions;
}

/** Use the latest membership or assistant setting to check the recipient. */
function activeTarget(rows: StoredEvent[], input: AccessCommand) {
  if (input.granteeKind === 'member') {
    /** Keep the last event that decided membership. */
    function changesMembership(row: StoredEvent) {
      return legacyMemberRole(row.event) !== undefined;
    }
    const current = rows.findLast(changesMembership);
    if (!current || !legacyMemberRole(current.event)) return false;
    const fields = z.record(z.string(), z.unknown()).parse(current.event.data);
    return fields['memberId'] === input.granteeId;
  }
  const created = rows[0]?.event;
  const fields = z.record(z.string(), z.unknown()).parse(created?.data ?? {});
  if (created?.type !== `${input.granteeKind}.created` ||
      fields[`${input.granteeKind}Id`] !== input.granteeId) return false;
  let active = true;
  for (const row of rows) {
    if (row.event.type !== 'assistant.settings_changed') continue;
    const data = z.record(z.string(), z.unknown()).parse(row.event.data);
    if (typeof data['active'] === 'boolean') active = data['active'];
  }
  return active;
}

export { checkOriginal, appendGrant, prepareTargets };
