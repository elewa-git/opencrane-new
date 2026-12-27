/** @file Decide whether a turn may read or save notes through the Memory server. */
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { DecisionOutcome } from '@opencrane/events-decisions';
import { DecisionRefusal } from '@opencrane/protocol-gateway/refusal';
import {
  prepareMemoryContext,
  prepareMemorySend,
} from '@opencrane/models-decisions-memory/context';
import { priceTableId } from '@opencrane/models-pricing';

import type { PendingRequest } from './models/pending-request.model.ts';
import type { PreparedCall } from './models/prepared-call.model.ts';
import { toolModel, toolPermits } from './permit-reply.infra.ts';

const memoryPayer = z.object({
  payingGroupId: computerTurnStartedDataSchema.options[0].shape.payingGroupId.unwrap(),
});

/** A Memory dispatch needs a non-empty payer even though it incurs no model charge. */
function memoryPayingGroup(turn: StoredEvent)
{
  const payer = readEventFields(turn.event, memoryPayer);
  if (!payer.success)
    throw payer.error;
  return payer.data.payingGroupId;
}

/** Sign the loaded Memory only after checking stops, saving the decision and rechecking access. */
export async function memoryDecision(pending: PendingRequest, prepared: PreparedCall)
{
  const { req, res, services, audit } = pending;
  const { actor, binding, identity } = services;
  const permits = toolPermits(services);
  const { requestId } = audit;
  const { memoryClaims, raw, fresh, memoryReads, computer, turnToken, turn,
    admittedAt, root, confirmTurnOrigin, preparation } = prepared;
  if (!identity.memory)
    throw new Error('Memory signing unavailable');
  const memory = await prepareMemoryContext(actor.store, binding, memoryClaims, raw,
    req.headers, fresh.deadline, requestId, fresh.include, memoryReads);
  const policy = permits.bindPolicy(memory.policy);
  audit.contextDigest = memory.contextDigest;
  audit.callId = memory.callId;
  const modelCall = { model: toolModel, priceTableId, requestId,
    computerId: computer.computer, generation: computer.generation,
    assistantId: computer.assistant, requesterId: turnToken.requester,
    conversationId: turnToken.conversation, turnId: turnToken.turn, threadId: turnToken.thread,
    payingGroupId: memoryPayingGroup(turn), contextDigest: audit.contextDigest };
  await actor.checkBudget(modelCall, fresh, admittedAt, root.rootId);
  const decisionId = await audit.record(DecisionOutcome.Allow, 'memory_read_allowed');
  const budget = { modelCall, decisionId, admittedAt, ...root, confirmTurnOrigin };
  await fresh();
  const preparedPayload = { ...memory.payload, ...preparation };
  const memorySend = prepareMemorySend(preparedPayload, identity.memory.memoryContext);
  const permit = {
    policy, body: raw, requestId, confirmAccess: fresh, accessDeadline: fresh.deadline,
    budget, memory: memorySend,
  };
  permits.setPermit(res, DecisionOutcome.Allow, permit);
  res.setHeader(DecisionRefusal.RequestIdHeader, requestId);
  res.end('{}');
}
