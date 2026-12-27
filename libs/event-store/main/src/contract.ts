/** @file Check commands and stored events and describe the evidence returned after a write. */
import type { AppendRecovery, AppendStatus } from '@opencrane/event-store-receipts';
import type {
  AppendFailure,
  AppendRefusalReason,
  CheckedRejection,
} from '@opencrane/event-store-receipts/types';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { validateMcpCatalogue } from '@opencrane/events-tools-revisions';
import {
  ToolDiscoveryEventType,
  mcpServerDiscoveredDataSchema,
} from '@opencrane/events-tools-catalogue';
import { getEventDefinition } from "@opencrane/events/event-lookup";
import { conversationEventId } from "@opencrane/events-conversations/identity";
import { chatIdSchema } from "@opencrane/events-conversations/ids";
import { groupConversationCommandSchema } from "@opencrane/events-conversations-membership/groups";
import { memoryWrittenIdentity, memoryValueEventSchema } from "@opencrane/events-memory-records";
import { parseEventByType } from "@opencrane/events/parse";
import type { EventEnvelope } from "@opencrane/events-envelope/types";

/** Identify a saved event by its position in the log. */
export interface StoredEvent {
  sequence: number;
  event: EventEnvelope;
}

/** Supply a proposed event and the conditions that must still hold at publication. */
export interface AppendCommand {
  event: unknown;
  expectedSequence: number;
  /** Stop retries when the caller's access check expires. Use store.clock.now(). */
  deadline?: number;
  /** Recheck the caller's original access snapshot inside the conditional append. */
  checkAccess?: () => Promise<unknown>;
  /** Stop further publishes when the caller withdraws permission. */
  signal?: AbortSignal;
  /** Check this subject through expectedSequence and find no earlier matching command. */
  historyChecked?: true;
  /** Check the whole category, such as member-*, instead of one entity. */
  expectedSubject?: string;
  /** Check the whole log position for selected changes that read several streams. */
  expectedGlobalSequence?: number;
}

/** Record how the store resolved the command, including evidence from an earlier attempt. */
export type AppendOutcome =
  | { kind: typeof AppendStatus.Appended }
  | { kind: typeof AppendRecovery.DuplicateSaved; saved: StoredEvent }
  | { kind: CheckedRejection; rows: StoredEvent[]; possiblyPublished: boolean }
  | { kind: AppendFailure; possiblyPublished: boolean }
  | { kind: typeof AppendStatus.Rejected; reason: AppendRefusalReason; possiblyPublished: boolean };

/** Tell the caller which result is confirmed and retain any private recovery evidence. */
export type AppendResult = (
  | { status: typeof AppendStatus.Appended; sequence: number }
  | { status: typeof AppendStatus.Conflict }
  | { status: typeof AppendStatus.Unavailable; cause: unknown }
  | { status: typeof AppendStatus.Rejected; reason: AppendRefusalReason }
) & { outcome?: AppendOutcome };

/** Events use names like member-alice; NATS changes that to ev.member.alice. */
export function wireSubject(subject: string): string {
  const parts = /^(chat-state|[a-z]+)-([^.*>\s]+)$/.exec(subject);
  if (!parts) {
    throw new Error("Invalid entity subject");
  }
  return `ev.${parts[1]}.${parts[2]}`;
}

/** Identify invalid stored records without disclosing their contents to a caller. */
export const invalidStoredEventMessage = 'Invalid stored event';

/** Check the recorded event and its stream before allowing replay. */
export function decodeEvent(data: Uint8Array, subject: string): EventEnvelope
{
  const decoder = new TextDecoder();
  const text = decoder.decode(data);
  const parsed = parseEventByType(JSON.parse(text));
  if (!parsed.success || wireSubject(parsed.event.subject) !== subject) {
    throw new Error(invalidStoredEventMessage);
  }
  return parsed.event;
}

export function validateCommand(
  command: AppendCommand,
): EventEnvelope | undefined {
  const parsed = parseEventByType(command.event);
  if (
    !parsed.success ||
    !Number.isSafeInteger(command.expectedSequence) ||
    command.expectedSequence < 0 ||
    !validHistoryCheck(command)
  ) {
    return undefined;
  }
  const event = parsed.event;
  if (!validEventWrite(event)) {
    return undefined;
  }
  if (!validGlobalPosition(command, event)) {
    return undefined;
  }
  if (!validExpectedSubject(command, event)) {
    return undefined;
  }
  if (
    !event.commandId ||
    !event.principal ||
    !/^(chat-state|[a-z]+)-([^.*>\s]+)$/.test(event.subject)
  ) {
    return undefined;
  }
  if (event.type === 'conversation.closed') {
    return event;
  }
  return event.subject.startsWith(`${getEventDefinition(event.type)?.stream}-`)
    ? event
    : undefined;
}

/** Check the writer and required event details before the store accepts an append. */
function validEventWrite(event: EventEnvelope): boolean {
  if ((event.type === HostedImageEventType.Checked || event.type === HostedImageEventType.ScanClaimed) &&
      (event.principal?.kind !== 'system' || event.principal.id !== 'models')) {
    return false;
  }
  if (!validConversationWrite(event)) {
    return false;
  }
  if (!validCurrentMemoryWrite(event)) {
    return false;
  }
  return validMcpSnapshot(event);
}

function validConversationWrite(event: EventEnvelope): boolean {
  const stream = getEventDefinition(event.type)?.stream;
  if (stream !== 'conversation' && stream !== 'participation') {
    return true;
  }
  try {
    conversationEventId(event);
  } catch {
    // Refuse inconsistent ids before a saved event can block replay or job routing.
    return false;
  }
  if (typeof event.data !== 'object' || event.data === null) {
    return false;
  }
  if (event.type === 'conversation.created' && Reflect.get(event.data, 'mode') === 'group') {
    return groupConversationCommandSchema.safeParse(event.data).success;
  }
  if (stream !== 'participation') {
    return true;
  }
  if (event.type === 'conversation.closed') {
    // Keep older append callers working. The server writes new closes to participation.
    return true;
  }
  const actorField = event.type === 'participant.added' ? 'addedBy' : 'removedBy';
  const fields = ['conversationId', 'participantId', actorField];
  for (const field of fields) {
    const id: unknown = Reflect.get(event.data, field);
    if (!chatIdSchema.safeParse(id).success) {
      return false;
    }
  }
  return true;
}

function validExpectedSubject(command: AppendCommand, event: EventEnvelope): boolean {
  const expected = command.expectedSubject;
  if (expected === undefined || expected === event.subject) {
    return true;
  }
  if (event.type === 'conversation.closed' && event.subject.startsWith('conversation-')) {
    return expected === 'conversation-*';
  }
  const category = `${getEventDefinition(event.type)?.stream}-*`;
  return expected === category;
}

function validCurrentMemoryWrite(event: EventEnvelope): boolean {
  if (event.type !== 'memory.written' && event.type !== 'memory.corrected') {
    return true;
  }
  const identity = memoryWrittenIdentity(event);
  if (identity === null) {
    // Preserve legacy corrections; apply ownership checks to versioned values.
    return event.type === 'memory.corrected';
  }
  // Refuse an ownership mismatch before it can stop a later replay.
  const scopeFields = [identity.silo, identity.scopeKind, identity.ownerId];
  if (identity.scopeId !== sha256HexOfJson(scopeFields)) {
    return false;
  }
  const binding = [identity.silo, identity.scopeId, identity.scopeKind, identity.ownerId,
    identity.memoryId, identity.revision];
  const expectedKeyId = `key:${sha256HexOfJson(binding)}`;
  const value = memoryValueEventSchema.parse(event);
  return value.data.keyId === expectedKeyId;
}

function validHistoryCheck(command: AppendCommand): boolean {
  if (command.historyChecked !== undefined && command.historyChecked !== true) return false;
  const deadline = command.deadline;
  if (deadline === undefined) return true;
  return Number.isFinite(deadline) && deadline >= 0;
}

function validGlobalPosition(command: AppendCommand, event: EventEnvelope) {
  const sequence = command.expectedGlobalSequence;
  if (sequence === undefined) {
    return true;
  }
  const supported = event.type === 'conversation.child_result_published' ||
    event.type === 'connection.created' ||
    event.type === 'mcp.configuration_observed' ||
    event.type === 'ownership.seeded' ||
    event.type === 'provider.managed_calls_drain_set' ||
    event.type === 'provider.managed_calls_enabled';
  return supported && Number.isSafeInteger(sequence) && sequence >= 0;
}

export function sameCommand(a: EventEnvelope, b: EventEnvelope): boolean {
  return (
    a.silo === b.silo &&
    a.commandId === b.commandId &&
    a.subject === b.subject &&
    a.principal?.id === b.principal?.id &&
    a.principal?.kind === b.principal?.kind
  );
}

/** Check the saved tool list and its digest before accepting a dated MCP catalogue. */
function validMcpSnapshot(event: EventEnvelope): boolean {
  let data: unknown;
  if (event.type === ToolDiscoveryEventType.Discovered) {
    data = event.data;
  } else if (event.type === ToolDiscoveryEventType.ToolsChanged) {
    if (typeof event.data !== 'object' || event.data === null) {
      return false;
    }
    data = Reflect.get(event.data, 'catalogue');
  } else {
    return true;
  }
  if (data === undefined) {
    return true;
  }
  try {
    const catalogue = mcpServerDiscoveredDataSchema.parse(data);
    if (event.type === ToolDiscoveryEventType.ToolsChanged) {
      if (typeof event.data !== 'object' || event.data === null ||
          catalogue.serverId !== Reflect.get(event.data, 'serverId') ||
          catalogue.schemaDigest !== Reflect.get(event.data, 'newSchemaDigest')) {
        return false;
      }
    }
    if (catalogue.checkedAt !== undefined) {
      validateMcpCatalogue(catalogue);
    }
    return true;
  } catch {
    return false;
  }
}

export function matchesConversationRead(event: EventEnvelope, subject: string): boolean {
  if (event.subject === subject) return true;
  const conversationId = subject.slice('conversation-'.length);
  return event.subject === `participation-${conversationId}` &&
    event.type === 'conversation.closed';
}
