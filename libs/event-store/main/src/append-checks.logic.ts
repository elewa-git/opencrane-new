/**
 * @file Refuse a write that the event log should never hold.
 *
 * The store runs these checks before every append. A bad record cannot be deleted later and would
 * stop each reader that replays it.
 */
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { childResultPublished } from '@opencrane/events-conversations-children/publication';
import { AccountEventType } from '@opencrane/events-connections/accounts';
import { GatewayEventType } from '@opencrane/events-tools-gateway';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { validateMcpCatalogue } from '@opencrane/events-tools-revisions';
import {
  ToolDiscoveryEventType,
  mcpServerDiscoveredDataSchema,
} from '@opencrane/events-tools-catalogue';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { conversationEventId, ChatStream } from '@opencrane/events-conversations/identity';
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
): EventEnvelope | undefined
{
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
  if (event.type === ConversationEventType.Closed) {
    return event;
  }
  return event.subject.startsWith(`${getEventDefinition(event.type)?.stream}-`)
    ? event
    : undefined;
}

/** Check the writer and required event details before the store accepts an append. */
function validEventWrite(event: EventEnvelope): boolean
{
  if ((event.type === HostedImageEventType.Checked || event.type === HostedImageEventType.ScanClaimed) &&
      (event.principal?.kind !== PrincipalKind.System || event.principal.id !== EventSource.Models)) {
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
function validConversationWrite(event: EventEnvelope): boolean
{
  const stream = getEventDefinition(event.type)?.stream;
  if (stream !== ChatStream.Conversation && stream !== ChatStream.Participation) {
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
  if (event.type === ConversationEventType.Created &&
      event.data['mode'] === ConversationMode.Group) {
    return groupConversationCommandSchema.safeParse(event.data).success;
  }
  if (stream !== ChatStream.Participation) {
    return true;
  }
  if (event.type === ConversationEventType.Closed) {
    // Keep older append callers working. The server writes new closes to participation.
    return true;
  }
  const actor = event.type === ConversationEventType.ParticipantAdded
    ? event.data['addedBy']
    : event.data['removedBy'];
  return chatIdSchema.safeParse(event.data['conversationId']).success &&
    chatIdSchema.safeParse(event.data['participantId']).success &&
    chatIdSchema.safeParse(actor).success;
}

/** Accept a listed subject, or the wildcard for the event's own kind of stream. */
function validExpectedSubject(command: AppendCommand, event: EventEnvelope): boolean
{
  const expected = command.expectedSubject;
  if (expected === undefined || expected === event.subject) {
    return true;
  }
  if (event.type === ConversationEventType.Closed &&
      event.subject.startsWith(`${ChatStream.Conversation}-`)) {
    return expected === `${ChatStream.Conversation}-*`;
  }
  const category = `${getEventDefinition(event.type)?.stream}-*`;
  return expected === category;
}

/** Refuse a Memory entry whose owner does not match its scope. */
function validCurrentMemoryWrite(event: EventEnvelope): boolean
{
  if (event.type !== MemoryChangeEventType.Written && event.type !== MemoryChangeEventType.Corrected) {
    return true;
  }
  const identity = memoryWrittenIdentity(event);
  if (identity === null) {
    // Preserve legacy corrections; apply ownership checks to versioned values.
    return event.type === MemoryChangeEventType.Corrected;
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
function validHistoryCheck(command: AppendCommand): boolean
{
  if (command.historyChecked !== undefined && command.historyChecked !== true)
    return false;
  const deadline = command.deadline;
  if (deadline === undefined)
    return true;
  return Number.isFinite(deadline) && deadline >= 0;
}

/** Allow a position across the whole log only for the few events that depend on it. */
function validGlobalPosition(command: AppendCommand, event: EventEnvelope)
{
  const sequence = command.expectedGlobalSequence;
  if (sequence === undefined) {
    return true;
  }
  const supported = event.type === childResultPublished ||
    event.type === AccountEventType.Created ||
    event.type === GatewayEventType.MemberObserved ||
    event.type === OwnershipEventType.Seeded ||
    event.type === ProviderEventType.ManagedCallsDrainSet ||
    event.type === ProviderEventType.ManagedCallsEnabled;
  return supported && Number.isSafeInteger(sequence) && sequence >= 0;
}

/** Check the saved tool list and its digest before accepting a dated MCP catalogue. */
function validMcpSnapshot(event: EventEnvelope): boolean
{
  let data: EventEnvelope['data'][string];
  if (event.type === ToolDiscoveryEventType.Discovered) {
    data = event.data;
  } else if (event.type === ToolDiscoveryEventType.ToolsChanged) {
    if (typeof event.data !== 'object' || event.data === null) {
      return false;
    }
    data = event.data['catalogue'];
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
          catalogue.serverId !== event.data['serverId'] ||
          catalogue.schemaDigest !== event.data['newSchemaDigest']) {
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
