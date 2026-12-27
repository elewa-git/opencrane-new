/** @file Check who may read, write or pay for a private session with an assistant. */

import { z } from 'zod';

import { AssistantKind } from '@opencrane/events-agents/kinds';
import { unavailableMemberCheck } from '@opencrane/people-access/member-permissions';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events/session-configuration';
import {
  AuthorityApplying, groupMembership,
} from '@opencrane/people-access/paying-group';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { readFirstEvent } from '@opencrane/event-store-reads-positions/first';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readActiveMember, GroupRefused } from '@opencrane/people-access/member-authority';

type SessionAuthorityOptions = { silo: string; store: EventStore; binding: Binding };
const payingGroupIdSchema = z.string();
const sessionFields = {
  assistantId: z.string(), createdBy: z.string(), payingGroupId: payingGroupIdSchema.optional(),
};
const sessionSchema = z.object(sessionFields);
// Read only the creation event. Later messages cannot change the session's owner or payer.
/** Use the caller’s deadline when checking a saved creation record. */
export async function creationEvent(store: Pick<EventStore, 'readStream'>, silo: string,
  subject: string, type: string, deadline = performance.now() + 10_000)
{
  const request = { silo, subject, type, deadline };
  const row = await readFirstEvent(store, request);
  return row.event;
}

// Keep saved conversations readable after the member loses permission to spend.
/** Reuse the conversation event that the participation check already verified. */
export async function readPrivateSession(options: SessionAuthorityOptions,
  memberId: string, conversationId: string, creation: Awaited<ReturnType<typeof creationEvent>>,
  deadline: number)
{
  const session = await privateSessionCreation(options, conversationId, creation, deadline);
  await requirePrivateReader(options, memberId, session, deadline);
}

/** Share assistant checks only within one member’s list request. */
export function privateSessionReader(options: SessionAuthorityOptions, memberId: string)
{
  const assistants = new Map<string, ReturnType<typeof creationEvent>>();
  const permissions = new Map<string, Promise<void>>();
  /** Check the requester for each chat even when the assistant is the same. */
  async function read(conversationId: string,
    creation?: Awaited<ReturnType<typeof creationEvent>>)
  {
    const event = creation ?? await creationEvent(options.store, options.silo,
      `conversation-${conversationId}`, 'conversation.created');
    const created = sessionSchema.parse(event.data);
    let assistantRead = assistants.get(created.assistantId);
    if (!assistantRead) {
      assistantRead = creationEvent(options.store, options.silo,
        `assistant-${created.assistantId}`, 'assistant.created');
      assistants.set(created.assistantId, assistantRead);
    }
    const assistantEvent = await assistantRead;
    const assistant = sessionAssistantSchema.parse(assistantEvent.data);
    if (assistant.kind !== AssistantKind.Team) {
      return;
    }
    requirePrivateRequester(memberId, created.createdBy);
    let permission = permissions.get(created.assistantId);
    if (!permission) {
      permission = sharedAssistantRead(options, memberId, created.assistantId, assistantEvent);
      permissions.set(created.assistantId, permission);
    }
    await permission;
  }
  return read;
}

/** Find the original requester and assistant before deciding which checks apply. */
export async function privateSessionCreation(options: SessionAuthorityOptions,
  conversationId: string, creation?: Awaited<ReturnType<typeof creationEvent>>, deadline?: number)
{
  const event = creation ?? await creationEvent(options.store, options.silo,
    `conversation-${conversationId}`, 'conversation.created', deadline);
  const created = sessionSchema.parse(event.data);
  const assistantEvent = await creationEvent(options.store, options.silo,
    `assistant-${created.assistantId}`, 'assistant.created', deadline);
  const assistant = sessionAssistantSchema.parse(assistantEvent.data);
  return { created, assistantEvent, assistant };
}

type PrivateSession = Awaited<ReturnType<typeof privateSessionCreation>>;

/** Keep a colleague’s private chat separate even when both use the same assistant. */
function requirePrivateRequester(memberId: string, requesterId: string)
{
  if (requesterId !== memberId) {
    throw new GroupRefused('Private session belongs to another requester');
  }
}

/** Require the original requester and current access to the group assistant. */
export async function requirePrivateReader(options: SessionAuthorityOptions,
  memberId: string, session: PrivateSession, deadline?: number)
{
  if (session.assistant.kind !== AssistantKind.Team) {
    return;
  }
  requirePrivateRequester(memberId, session.created.createdBy);
  await sharedAssistantRead(options, memberId, session.created.assistantId, session.assistantEvent,
    deadline);
}

// Recheck only team access before writing. Stopping a turn does not spend money.
/** Return a check the caller can repeat just before saving the command. */
export async function writePrivateSession(options: SessionAuthorityOptions,
  memberId: string, conversationId: string, stopping: boolean)
{
  const session = await privateSessionCreation(options, conversationId);
  if (session.assistant.kind !== AssistantKind.Team) {
    return;
  }
  if (session.created.createdBy !== memberId) {
    throw new GroupRefused('Private session belongs to another requester');
  }
  const subjects = [`member-${memberId}`, `assistant-${session.created.assistantId}`,
    `team-${session.assistant.ownerId}`];
  const fresh = await authorityFence(options.store, performance.now(), subjects);
  if (stopping) {
    await readActiveMember(options.store, options.binding, memberId);
    await requirePrivateReader(options, memberId, session);
  } else {
    const payer = session.created.payingGroupId;
    const sessionInput = { conversation: session.created,
      assistantKind: session.assistant.kind,
      assistantPayingGroupId: session.assistant.payingGroupId, memoryEnabled: false };
    const configuration = sessionConfiguration(sessionInput);
    if (!payer || !configuration.payerMatchesAssistant) {
      throw new GroupRefused('Paying group must match the assistant');
    }
    await sharedAssistantAuthority(options, memberId, session.created.assistantId, payer, fresh);
  }
  await fresh();
  return fresh;
}

/** Catch a group removal that arrives while the permission service replies. */
export async function sharedAssistantRead(options: SessionAuthorityOptions, memberId: string,
  assistantId: string, event?: Awaited<ReturnType<typeof creationEvent>>, deadline?: number)
{
  const { store, silo, binding } = options;
  const created = event ?? await creationEvent(store, silo,
    `assistant-${assistantId}`, 'assistant.created', deadline);
  const assistant = sessionAssistantSchema.parse(created.data);
  const auth = memberAuthorisation(binding);
  const teamSubject = `team-${assistant.ownerId}`;
  const position = await store.head(teamSubject, deadline);
  const membership = groupMembership(store, silo, memberId, assistant.ownerId,
    { binding, deadline });
  const receiptCheck = auth.checkApplied(created.id);
  const permissionCheck = auth.actsFor(memberId, assistantId);
  const checks = [membership, receiptCheck, permissionCheck] as const;
  const [, receipt, permission] = await Promise.all(checks);
  if (receipt.status === unavailableMemberCheck) {
    throw receipt.error;
  }
  if (permission.status === unavailableMemberCheck) {
    throw permission.error;
  }
  if (!receipt.allowed) {
    throw new AuthorityApplying('Assistant is still being applied');
  }
  if (!permission.allowed) {
    throw new GroupRefused('Assistant authority unavailable');
  }
  // Check the saved membership again if it changed while OpenFGA was replying.
  if (await store.head(teamSubject, deadline) !== position) {
    await groupMembership(store, silo, memberId, assistant.ownerId, { binding, deadline });
  }
}

/** Check both groups within the existing time limit before allowing spending. */
export async function sharedAssistantAuthority(options: SessionAuthorityOptions, memberId: string,
  assistantId: string, payingGroupId: string,
  fresh: Awaited<ReturnType<typeof authorityFence>>)
{
  fresh.include(`member-${memberId}`, `assistant-${assistantId}`);
  const event = await creationEvent(options.store, options.silo,
    `assistant-${assistantId}`, 'assistant.created', fresh.deadline);
  const assistant = sessionAssistantSchema.parse(event.data);
  fresh.include(`team-${assistant.ownerId}`, `team-${payingGroupId}`);
  // Check active membership and its receipts with each group; ownership is not required.
  for (const groupId of new Set([assistant.ownerId, payingGroupId])) {
    await groupMembership(options.store, options.silo, memberId,
      groupId, { binding: options.binding, deadline: fresh.deadline });
  }
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(event.id)) {
    throw new AuthorityApplying('Assistant is still being applied');
  }
  const permission = await auth.actsFor(memberId, assistantId);
  if (permission.status === unavailableMemberCheck) {
    throw permission.error;
  }
  if (!permission.allowed) {
    throw new GroupRefused('Assistant authority unavailable');
  }
  await fresh();
}
