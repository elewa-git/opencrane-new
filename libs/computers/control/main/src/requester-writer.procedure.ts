/** @file Give the requester temporary desktop input and check their access at every step. */
import type { z } from 'zod';

import { grantWriter, renewWriter, returnWriter } from '@opencrane/computers-control-leases';
import { readyIdentity } from '@opencrane/computers-control-leases/commands';
import { WriterSlot } from '@opencrane/computers-control-leases/session';
import {
  ControlFailure, type Grant, type Renew, type Return,
} from '@opencrane/computers-control-leases/types';
import { chatAccess } from '@opencrane/conversations-participation/access';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

import type { takeComputer } from './computer-control-facts.logic.ts';
import { confirmRequest, controlAccess, refusalAccess } from './control-access.procedure-step.ts';
import { writerIdentitySchema } from './control-request.schema.ts';
import { ControlConflict, RequesterOnly, requesterOnlyMessage } from './takeover-errors.ts';
import { loadControl } from './takeover.ts';

/** Identify the local permission check without submitting a second control request. */
const writerAccessCommandId = 'writer-access';

/** Limit desktop input to the requester while the original grant still holds. */
async function writerAccess(options: ChatOptions, memberId: string,
  raw: z.input<typeof writerIdentitySchema>)
{
  const input = writerIdentitySchema.parse(raw);
  if (input.requesterId !== memberId)
    throw new RequesterOnly(requesterOnlyMessage);
  const loaded = await loadControl(options, input.conversationId, input.requesterEventId);
  const { chat, computer, accessOptions } = loaded;
  const access = { memberId, conversationId: input.conversationId };
  await chatAccess(accessOptions, access);
  if (chat.conversationClosed || chat.latestHuman?.id !== input.requesterEventId
    || chat.latestHuman.authorId !== memberId)
    throw new RequesterOnly(requesterOnlyMessage);
  const ready = writerReady(computer, input);
  const request = { commandId: writerAccessCommandId, conversationId: input.conversationId,
    requesterEventId: input.requesterEventId, generation: input.generation };
  const authority = await refusalAccess(accessOptions, memberId, request, chat, computer);
  const validation = { chat, store: options.store, authority };
  await controlAccess(accessOptions, memberId, request, ready, validation);
  /** Recheck access before recording the writer change. */
  async function checkBeforeAppend()
  {
    await authority();
    await confirmRequest(options.store, options.silo, input.conversationId,
      chat.sequence, authority.deadline);
    await authority();
  }
  return checkBeforeAppend;
}

/** Check the computer identity against the saved writer request. */
function writerReady(computer: ReturnType<typeof takeComputer> | undefined,
  input: z.infer<typeof writerIdentitySchema>)
{
  const ready = readyIdentity.safeParse(computer?.lifecycle?.event.data);
  if (computer?.lifecycle?.event.type !== computerReady || !ready.success
    || ready.data.assistantId !== input.assistantId
    || ready.data.computerId !== input.computerId
    || ready.data.generation !== input.generation || ready.data.podUid !== input.podUid) {
    throw new ControlConflict(ControlFailure.Conflict);
  }
  return ready.data;
}

/** Grant temporary desktop input to the authorised requester. */
export async function startRequesterWriter(options: ChatOptions, memberId: string, raw: Grant)
{
  const checkAccess = await writerAccess(options, memberId, raw);
  return grantWriter(options.store, options.silo, raw, checkAccess);
}

/** Keep the writer active only while its permissions hold. */
export async function renewRequesterWriter(options: ChatOptions, memberId: string, raw: Renew)
{
  const checkAccess = await writerAccess(options, memberId, raw);
  return renewWriter(options.store, options.silo, raw, checkAccess);
}

/** Record the end of the requester’s control. */
export async function returnRequesterWriter(options: ChatOptions, memberId: string, raw: Return)
{
  const checkAccess = await writerAccess(options, memberId, raw);
  return returnWriter(options.store, options.silo, raw, checkAccess);
}

/** Reserve a single writer for the checked computer session. */
export function requesterWriterSlot(options: ChatOptions, memberId: string, raw: Grant)
{
  /** Recheck access for the lifetime of the writer. */
  async function checkAccess()
  {
    const currentCheck = await writerAccess(options, memberId, raw);
    await currentCheck();
  }
  return new WriterSlot(options.store, options.silo, raw, checkAccess);
}
