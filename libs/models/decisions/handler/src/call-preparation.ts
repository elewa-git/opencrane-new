/**
 * @file
 * Gather the private context for a verified turn and open its access check.
 *
 * Everything returned here shares one deadline, so a slow step cannot stretch the time for which a
 * permission is trusted.
 */
import { decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import { DecisionRoute } from '@opencrane/events-decisions';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { readBody } from '@opencrane/models-decision-request';
import { confirmDecisionAccess } from '@opencrane/models-decisions-activity';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import {
  prepareMemoryDecision,
  memoryAccessStarted,
} from '@opencrane/models-decisions-memory/request';
import { preparePersonalCall } from '@opencrane/models-decisions-personal-tools';
import type { PersonalToolContext } from '@opencrane/tools-credentials-selection/types';

import { type PendingRequest, Stage } from './pending-request.ts';
import type { VerifiedTurn } from './turn-verification.ts';

/** Allow ten seconds to load earlier notes before the short access check begins. */
const loadedMemoryWindowMs = 10_000;

/** Hold the verified turn with its private context and the shared access check. */
export type PreparedCall = Awaited<ReturnType<typeof prepareCall>>;

/** Prepare private context before checking access. Use one deadline for all final checks. */
export async function prepareCall(pending: PendingRequest, verified: VerifiedTurn)
{
  const { services, req, audit, route, started, progress } = pending;
  const { actor, identity, binding, personalPreparation } = services;
  const { memoryClaims, conversation, turnToken, computer, activity, grants,
    managedRoute, memoryRoute, allocation } = verified;
  const { requestId } = audit;
  progress.stage = Stage.Memory;
  const memory = await prepareLoadedMemory(actor.store, binding, memoryClaims,
    conversation, performance.now() + loadedMemoryWindowMs);
  const raw = await readBody(req);
  let preparedPersonal: PersonalToolContext | undefined;
  if (route === DecisionRoute.Mcp && !memoryRoute) {
    const personalRequest = { assistantId: computer.assistant, url: req.url, body: raw,
      credentials: personalPreparation?.() };
    preparedPersonal = await preparePersonalCall(actor.store, binding, turnToken, personalRequest);
  }
  const memoryRequest = { memoryRoute, raw, headers: req.headers, requestId };
  const preparationServices = { identity, preparationRoute: services.permits?.preparationRoute };
  const preparedMemory = await prepareMemoryDecision(actor.store, binding, memoryClaims,
    memoryRequest, preparationServices);
  const { preparation, reads: memoryReads } = preparedMemory;
  const subjects = [`member-${turnToken.requester}`, `assistant-${computer.assistant}`];
  const historyPrepared = managedRoute || memory.loaded || allocation !== undefined;
  const accessStarted = preparedPersonal ? actor.store.clock.now() :
    memoryAccessStarted(historyPrepared, started, preparation, actor.store.clock);
  progress.stage = Stage.Authority;
  const authority = await decisionAuthorityFence(actor.store, accessStarted,
    subjects, turnToken.requester, computer.assistant, grants);
  /** Recheck the recorded turn before dispatch using the original access deadline. */
  async function confirmTurnOrigin()
  {
    await allocation?.confirm(authority.deadline);
  }
  const approval = { needed: false };
  /** Check for a saved prohibition before checking the member's current permissions. */
  async function confirmAccess()
  {
    await confirmTurnOrigin();
    await confirmDecisionAccess(activity, authority, approval.needed, true);
  }
  const snapshot = { include: authority.include, head: authority.head,
    deadline: authority.deadline };
  const access = Object.assign(confirmAccess, snapshot);
  const confirmLoadedMemory = memory.confirm.bind(undefined, access);
  const fresh = Object.assign(confirmLoadedMemory, snapshot);
  audit.context = { requesterId: turnToken.requester, assistantId: computer.assistant };
  audit.correlation = { conversationId: turnToken.conversation, turnId: turnToken.turn };
  audit.contextDigest = sha256HexOfJson([computer, turnToken]);
  return {
    ...verified, raw, memory, memoryReads, preparation, preparedPersonal, approval,
    fresh, confirmTurnOrigin,
  };
}
