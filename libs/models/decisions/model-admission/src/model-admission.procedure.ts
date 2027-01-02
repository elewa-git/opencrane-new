/**
 * @file
 * Decide who pays for a model request: the organisation or the member's own ChatGPT plan.
 *
 * The decision handler calls this once the turn has been verified. For a personal plan it also
 * prepares the reply, which records the decision before anything is sent.
 */
import { randomUUID } from 'node:crypto';

import type { z } from 'zod';

import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import type { Binding } from '@opencrane/authz/client';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { conversationEventId, ChatStream } from '@opencrane/events-conversations/identity';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { readFirstEvent } from '@opencrane/event-store-reads-positions/first';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { envelope } from '@opencrane/event-store/model-event';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';
import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';
import { requireActiveConversationTurn } from '@opencrane/models-decisions-activity';
import { queuedPosition } from '@opencrane/models-decisions-activity/queued-message';
import { requireOrganisationTurn } from '@opencrane/budgets-root';
import { turnRootBinding } from '@opencrane/budgets-root/allowance';
import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { requireModelRoute } from '@opencrane/models-decisions-turn-claims/token';
import { requestSchema } from '@opencrane/models-requests';
import { activeMember } from '@opencrane/people-access/member-authority';
import { ModelRequestRefused as RequestRefused } from '@opencrane/budgets-replay';
import { chatGptPlan } from '@opencrane/budgets-reservations/dispatch';
import type { ModelCall } from '@opencrane/budgets-replay/types';
import { DecisionOutcome, DecisionRoute, DecisionEventType } from '@opencrane/events-decisions';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { MemberRole } from '@opencrane/events-people-membership';

import { personalStepId, recordRequestedTools } from './steps.ts';
import type { DecisionIdentity } from './decision-identity.schema.ts';
import type { ModelAdmissionRequest } from './models/decision-access.model.ts';
import { decisionContext, isConversationCreated } from './decision-context.ts';
import { privateChatToken, savedPlanReference } from './saved-plan.logic.ts';

/** Record that the member's own ChatGPT plan, not a paid reservation, allowed the request. */
const chatGptPlanAllowed = 'chatgpt_plan_allowed';

/** Identify which account covers this call after the turn has passed its checks. */
export const ModelPayer = {
  /** Reserve the cost against the organisation's budget. */
  Organisation: 'organisation',
  /** Use the member's confirmed personal plan. */
  ChatGpt: 'chatgpt',
} as const;

/** Hold the checked request and the plan chosen for it. */
type PersonalReplyPlan = { body: z.infer<typeof requestSchema>; reference: string | undefined };

/** Check the gateway request against the verified turn before selecting a payer. */
export async function modelAdmission(actor: BudgetActor, binding: Binding,
  identity: DecisionIdentity, request: ModelAdmissionRequest, plan?: ChatGptPlanConfirmation)
{
  const { raw, managedRoute, managedCallsEnabled, ...access } = request;
  requireModelRoute(identity.turnToken, managedRoute, managedCallsEnabled);
  const parsed = requestSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    throw new RequestRefused('Model request refused: use a supported model, a positive integer ' +
      'output bound (max_output_tokens: 16–2000), n = 1 and supported text/local tools only');
  }
  if (parsed.data.model !== identity.turnToken.model) {
    throw new Error('Model does not match turn grant');
  }
  const context = { ...access, resourceType: AssistantGrantResource.Model, resourceId: parsed.data.model };
  const call = await decisionContext(actor, binding, identity, context);
  const reference = savedPlanReference(request, call, plan);
  if (plan === undefined && reference === undefined) {
    requireOrganisationTurn(actor.state, call);
    return { payer: ModelPayer.Organisation, call };
  }
  if (plan) {
    requirePlanConfirmation(plan, actor.silo, call);
  }
  const memberId = await modelCreator(actor, identity, request);
  if ((plan?.memberId ?? call.requesterId) !== memberId) {
    throw new AuthorityRefused('Personal plan creator mismatch');
  }
  await activeMember(actor.store, binding, memberId, { requiredRole: RequiredMemberPermission.Member, fresh: access.fresh });
  const privateChat = memberId === call.requesterId && privatePlanTurn(identity.turnToken, request, reference);
  const replyPlan = { body: parsed.data, reference };
  const reply = privateChat ? privateReply(actor, binding, call, request, replyPlan) : undefined;
  return { payer: ModelPayer.ChatGpt, memberId, request: parsed.data, reply };
}

/** After switch-on only a saved private choice can use the separate subscription model. */
function privatePlanTurn(turn: DecisionIdentity['turnToken'], request: ModelAdmissionRequest,
  reference: string | undefined) {
  if (request.managedRoute || (request.managedCallsEnabled && !reference)) return false;
  return privateChatToken(turn);
}

/** Keep the authorised request and the creator's identity fixed until the offline send. */
function privateReply(actor: BudgetActor, binding: Binding, call: ModelCall,
  request: ModelAdmissionRequest, plan: PersonalReplyPlan)
{
  const { fresh, conversation, turn } = request;
  const { requesterId, assistantId, conversationId, turnId, contextDigest } = call;
  requireActiveConversationTurn(conversation, turnId);
  const admittedAt = queuedPosition(conversation, turn);
  const root = turnRootBinding(actor.state, conversationId, turnId);
  const body = structuredClone(plan.body);

  /** Save a decision and ask the budget actor to enforce Stop without a paid reservation. */
  async function admit(bodyDigest: string)
  {
    const callId = await personalStepId(actor, call, body.input, fresh.deadline);
    const requestId = randomUUID();
    const modelCall = { ...call, requestId, model: chatGptPlan };
    await actor.checkBudget(modelCall, fresh, admittedAt, root.rootId);
    const details = { requestId, callId, requesterId, assistantId, conversationId, turnId, contextDigest,
      route: DecisionRoute.Model, outcome: DecisionOutcome.Allow, reason: chatGptPlanAllowed };
    const event = envelope(actor.silo, 'decision-' + requestId, DecisionEventType.Recorded, details);
    const command = { event, expectedSequence: 0, historyChecked: true as const,
      deadline: fresh.deadline, checkAccess: fresh };
    const saved = await actor.store.append(command);
    if (saved.status !== AppendStatus.Appended)
      throw new Error('Decision audit unavailable');
    const dispatch = { callId, decisionId: event.id, bodyDigest, modelCall, ...root };
    await actor.admitDispatch(dispatch, fresh, admittedAt);
    return recordRequestedTools(actor, requestId, event.id, saved.sequence);
  }

  /** Check current membership before keeping a replacement for a possibly single-use token. */
  function confirmRotation()
  {
    return activeMember(actor.store, binding, requesterId, { requiredRole: MemberRole.Member });
  }

  /** Use the same clock that set the original deadline, even after Memory confirmation. */
  function isExpired()
  {
    return actor.store.clock.now() >= fresh.deadline;
  }

  /** Only the models process supplies the store with a simulated provider. */
  return function reply(grants: ChatGptGrants)
  {
    const dispatch = { admit, confirmRotation, isExpired, conversationId, turnId,
      reference: plan.reference };
    return grants.reply(actor.silo, requesterId, body, fresh, dispatch);
  };
}

/** Refuse a different turn or model without falling back to organisation payment. */
function requirePlanConfirmation(plan: ChatGptPlanConfirmation, silo: string, call: ModelCall) {
  if (plan.confirmed !== true || plan.silo !== silo || plan.model !== call.model ||
      plan.conversationId !== call.conversationId || plan.turnId !== call.turnId) {
    throw new AuthorityRefused('Personal plan confirmation refused');
  }
}

/** A child records who requested it. Only the saved parent identifies the group chat's creator. */
async function modelCreator(actor: BudgetActor, identity: DecisionIdentity,
  request: ModelAdmissionRequest)
{
  const creation = request.conversation.find(isConversationCreated);
  const { turnToken } = identity;
  if (!creation || creation.event.silo !== actor.silo ||
      conversationEventId(creation.event) !== turnToken.conversation) {
    throw new AuthorityRefused('Personal plan conversation refused');
  }
  const chat = conversationCreatedDataSchema.parse(creation.event.data);
  if (chat.mode !== ConversationMode.Assistant)
    throw new AuthorityRefused('Assistant chat required');
  const configuration = sessionConfiguration({ conversation: chat, memoryEnabled: false });
  if (configuration.sharingClass !== turnToken.sharingClass) {
    throw new AuthorityRefused('Personal plan sharing class mismatch');
  }
  if (!('contextKind' in chat)) return chat.createdBy;
  const { parentConversationId, sourcePosition } = chat.origin;
  return groupCreator(actor, parentConversationId, sourcePosition, request.fresh.deadline);
}

/** Read only the first event and require the group to predate the child's source message. */
async function groupCreator(actor: BudgetActor, parentConversationId: string,
  sourcePosition: number, deadline: number)
{
  const read = { silo: actor.silo, subject: `${ChatStream.Conversation}-${parentConversationId}`,
    type: ConversationEventType.Created, deadline };
  const parent = await readFirstEvent(actor.store, read);
  const group = conversationCreatedDataSchema.parse(parent.event.data);
  if (group.mode !== ConversationMode.Group || group.conversationId !== parentConversationId ||
      parent.sequence >= sourcePosition) {
    throw new AuthorityRefused('Personal plan parent refused');
  }
  return group.createdBy;
}
