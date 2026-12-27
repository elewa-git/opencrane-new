/** @file Record refused membership changes without keeping the rejected input. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import { memberCommandRefusedSchema } from '@opencrane/events-people-membership/records';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
type RefusalStore = Pick<EventStore, 'readStream' | 'append' | 'head'>;

/** Keep the submitted command and member together when recording a refusal. */
type RefusedMemberCommand = {
  /** Identify the person whose membership was involved. */
  memberId: string;
  /** Match retries of the same command. */
  commandId: string;
  /** Identify the invitation when the command concerns one. */
  invitationId?: string;
};

/** Identify a refused input without saving its private contents. */
export function refusalDigest(
  value: string | readonly (string | number)[] | RefusedMemberCommand,
): string {
  return sha256HexOfJson(value);
}

/** Return refused commands from the checked audit history for one member. */
export async function refusalHistory(store: RefusalStore, silo: string,
  memberId: string, deadline: number): Promise<StoredEvent[]> {
  const rows = await refusalAuditHistory(store, silo, memberId, deadline);
  return rows.filter(isRefusal);
}

/** Distinguish refused commands from other entries in the same audit stream. */
function isRefusal(row: StoredEvent) {
  return row.event.type === 'member.command_refused';
}

/** Check the complete member audit stream before using its last position. */
async function refusalAuditHistory(store: RefusalStore, silo: string,
  memberId: string, deadline: number): Promise<StoredEvent[]> {
  const subject = `memberaudit-${memberId}`;
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(subject, 1, deadline)) {
    if (row.event.silo !== silo || row.event.subject !== subject
      || rows.length >= 10_000) {
      throw new Error('Refusal history unavailable');
    }
    if (isRefusal(row)) {
      const data = memberCommandRefusedSchema.parse(row.event.data);
      if (data.memberId !== memberId) throw new Error('Refusal history unavailable');
    }
    rows.push(row);
  }
  return rows;
}

/** Record a refusal once per actor, operation, member, reason and UTC day. */
export async function recordMemberRefusal(store: RefusalStore, silo: string, actor: string,
  operation: 'invite' | 'join', input: RefusedMemberCommand,
  reason: string, time: Date): Promise<boolean> {
  if (!recordIdPattern.test(input.commandId)) {
    return false;
  }
  const attempted = {
    memberId: input.memberId, originalCommandDigest: refusalDigest(input.commandId),
    invitationId: input.invitationId, operation, reason, inputDigest: refusalDigest(input),
  };
  const data = memberCommandRefusedSchema.safeParse(attempted);
  if (!data.success) {
    return false;
  }
  const day = time.toISOString().slice(0, 10);
  const key = refusalDigest([silo, actor, operation, input.memberId, reason, day]);
  const deadline = performance.now() + 2_000;
  try {
    // Keep the last sequence from all audit types for the conditional append.
    const rows = await refusalAuditHistory(store, silo, input.memberId, deadline);
    /** Recognise a retry even if the original append reply was lost. */
    function matches(row: StoredEvent) {
      return isRefusal(row) && row.event.commandId === key && row.event.principal?.id === actor;
    }
    if (rows.some(matches)) {
      return true;
    }
    const event = serverEvent({
      id: key, commandId: key, silo, subject: `memberaudit-${input.memberId}`,
      type: 'member.command_refused', time: time.toISOString(),
      principal: { kind: 'human' as const, id: actor }, data: data.data,
    });
    const command = {
      event, expectedSequence: rows.at(-1)?.sequence ?? 0, historyChecked: true as const, deadline,
    };
    const result = await store.append(command);
    if (result.status === 'appended') {
      return true;
    }
    const updated = await refusalHistory(store, silo, input.memberId, deadline);
    return updated.some(matches);
  } catch {
    // Preserve the real refusal when its separate audit record cannot be saved.
    return false;
  }
}
