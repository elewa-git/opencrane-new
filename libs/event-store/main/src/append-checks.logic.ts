/**
 * @file Refuse a write that the event log should never hold.
 *
 * The store runs these checks before every append. A bad record cannot be deleted later and would
 * stop each reader that replays it.
 */
import { sha256HexOfJson } from '@opencrane/events-digest';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { validateMcpCatalogue } from '@opencrane/events-tools-revisions';
import {
  ToolDiscoveryEventType,
  mcpServerDiscoveredDataSchema,
} from '@opencrane/events-tools-catalogue';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { conversationEventId } from '@opencrane/events-conversations/identity';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { groupConversationCommandSchema } from '@opencrane/events-conversations-membership/groups';
import { memoryWrittenIdentity, memoryValueEventSchema } from '@opencrane/events-memory-records';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import type { AppendCommand } from './models/append-command.model.ts';

/**
 * Return the checked event, or nothing when the write must be refused. The event needs a command
 * ID, a person or system behind it and the stream that its type belongs to.
 */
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

/** Refuse a chat event whose ids do not match its stream. */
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

/** Accept a listed subject, or the wildcard for the event's own kind of stream. */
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

/** Refuse a Memory entry whose owner does not match its scope. */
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

/** Accept only an explicit history check and a usable deadline. */
function validHistoryCheck(command: AppendCommand): boolean {
  if (command.historyChecked !== undefined && command.historyChecked !== true) return false;
  const deadline = command.deadline;
  if (deadline === undefined) return true;
  return Number.isFinite(deadline) && deadline >= 0;
}

/** Allow a position across the whole log only for the few events that depend on it. */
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
