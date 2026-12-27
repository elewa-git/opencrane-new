/** @file Check the current requester, payer and model choice before allowing a turn. */

import { personalStepId, recordRequestedTools } from './steps.ts';
import { randomUUID } from 'node:crypto';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { isScheduledTurn } from '@opencrane/authz-turns/origin';
import type { DecisionGrants } from '@opencrane/authz-grants/decisions';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { conversationEventId } from '@opencrane/events-conversations/identity';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { readFirstEvent } from '@opencrane/event-store-reads-positions/first';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { type BudgetActor } from '@opencrane/budgets-actor';
import { envelope } from '@opencrane/event-store/model-event';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';
import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';
import { queuedMessage, queuedPosition, requireActiveConversationTurn } from '@opencrane/models-decisions-activity';
import { requireOrganisationTurn, turnRootBinding } from '@opencrane/budgets-root';
import { AuthorityRefused, authorityHistoryReader, currentAuthority,
  type authorityFence } from '@opencrane/authz-checks/authority';
import { legacyTurnSchema, parseTurnToken, requireModelRoute } from '@opencrane/models-decisions-turn-claims/token';
import type { decisionActivity } from '@opencrane/models-decisions-activity';
import { chatTask, modelForTask } from '@opencrane/models-routing';
import { requestSchema } from '@opencrane/models-requests';
import { activeMember } from '@opencrane/people-access/member-authority';
import { groupMembership } from '@opencrane/people-access/paying-group';
import { ModelRequestRefused as RequestRefused } from '@opencrane/budgets-replay';
import { chatGptPlan } from '@opencrane/budgets-reservations/dispatch';
import type { ModelCall } from '@opencrane/budgets-replay/types';
import { priceTableId } from '@opencrane/models-pricing';
import { messageEvidence } from '@opencrane/models-decisions-conversation/summary';
import type { CheckedDecisionCredentials } from '@opencrane/models-decisions-turn-claims/types';

const id = legacyTurnSchema.shape.assistant;
const generationNumberSchema = z.int();
const generationSchema = generationNumberSchema.nonnegative();
const computerFields = {
  silo: id,
  assistant: id,
  exp: z.int(),
  iat: z.int(),
  typ: z.literal('computer'),
  computer: id,
  generation: generationSchema,
};
const computerSchema = z.object(computerFields);

/** Check the verified claims against the gateway's computer and turn requirements. */
export function decisionIdentity(checked: CheckedDecisionCredentials)
{
  const computer = computerSchema.parse(checked.computer);
  const turnToken = parseTurnToken(checked.turn);
  return { computer, turnToken, liveSequence: checked.sequence };
}
export type DecisionIdentity = ReturnType<typeof decisionIdentity>;

export type DecisionContextAccess = {
  resourceType: string;
  resourceId: string;
  fresh: Awaited<ReturnType<typeof authorityFence>>;
  conversation: StoredEvent[];
  turn: StoredEvent;
  grants?: DecisionGrants | undefined;
};

/** Supply the verified turn and the gateway's fresh check for both access changes and Stop. */
export type ModelAdmissionRequest = Omit<DecisionContextAccess, 'resourceType' | 'resourceId'> & {
  raw: string;
  managedRoute: boolean;
  managedCallsEnabled: boolean;
};

type PersonalReplyPlan = { body: z.infer<typeof requestSchema>; reference: string | undefined };

/** Check the gateway request against the verified turn before selecting a payer. */
export async function modelAdmission(actor: BudgetActor, binding: Binding,
  identity: DecisionIdentity, request: ModelAdmissionRequest, plan?: ChatGptPlanConfirmation) {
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
  const context = { ...access, resourceType: 'model', resourceId: parsed.data.model };
  const call = await decisionContext(actor, binding, identity, context);
  const reference = savedPlanReference(request, call, plan);
  if (plan === undefined && reference === undefined) {
    requireOrganisationTurn(actor.state, call);
    return { payer: 'organisation' as const, call };
  }
  if (plan) {
    requirePlanConfirmation(plan, actor.silo, call);
  }
  const memberId = await modelCreator(actor, identity, request);
  if ((plan?.memberId ?? call.requesterId) !== memberId) {
    throw new AuthorityRefused('Personal plan creator mismatch');
  }
  await activeMember(actor.store, binding, memberId, { requiredRole: 'member', fresh: access.fresh });
  const privateChat = memberId === call.requesterId && privatePlanTurn(identity.turnToken, request, reference);
  const replyPlan = { body: parsed.data, reference };
  const reply = privateChat ? privateReply(actor, binding, call, request, replyPlan) : undefined;
  return { payer: 'chatgpt' as const, memberId, request: parsed.data, reply };
}

/** After switch-on only a saved private choice can use the separate subscription model. */
function privatePlanTurn(turn: DecisionIdentity['turnToken'], request: ModelAdmissionRequest,
  reference: string | undefined) {
  if (request.managedRoute || (request.managedCallsEnabled && !reference)) return false;
  return privateChatToken(turn);
}

/** Only the owner's private chat may use a personal subscription. */
function privateChatToken(turn: DecisionIdentity['turnToken'])
{
  return !turn.sharingClass && turn.task === chatTask && !isScheduledTurn(turn.conversation);
}

const savedPlan = messageEvidence.pick({ chatGptPlanRef: true });

/** Keep malformed plan references until we have compared both sides of the saved choice. */
function planReference(row: StoredEvent)
{
  const checked = readEventFields(row.event, savedPlan);
  if (!checked.success)
    throw checked.error;
  return checked.data.chatGptPlanRef;
}

/** Never allow a second confirmation or a missing message to change a recorded payer. */
function savedPlanReference(request: Pick<ModelAdmissionRequest, 'conversation' | 'turn'>,
  call: Pick<ModelCall, 'requesterId'>, plan?: ChatGptPlanConfirmation) {
  const message = queuedMessage(request.conversation, request.turn);
  const reference = planReference(request.turn);
  const queued = message && planReference(message);
  if (queued !== reference || (message && plan)) {
    throw new AuthorityRefused('Turn payer changed');
  }
  if (reference !== undefined && (message?.event.principal?.kind !== 'human' ||
      message.event.principal.id !== call.requesterId)) {
    throw new AuthorityRefused('Personal plan requester mismatch');
  }
  return messagePostedDataSchema.shape.chatGptPlanRef.parse(reference);
}

const optionalText = z.string().optional().catch(undefined);
const savedPayer = sessionAssistantSchema.shape.payingGroupId.catch(undefined);
const assistantBinding = z.object({
  kind: sessionAssistantSchema.shape.kind.optional().catch(undefined),
  payingGroupId: savedPayer,
});
const conversationBinding = z.object({
  assistantId: z.string(),
  createdBy: optionalText,
  contextKind: optionalText,
  payingGroupId: savedPayer,
});
const turnPayer = sessionAssistantSchema.pick({ payingGroupId: true }).required();

/** A personal tool call must still belong to the creator of this assistant's chat. */
function ownsChat(created: StoredEvent, token: DecisionIdentity['turnToken'])
{
  const chat = readEventFields(created.event, conversationBinding);
  return chat.success && chat.data.createdBy === token.requester &&
    chat.data.assistantId === token.assistant;
}

type ToolActivity = Awaited<ReturnType<typeof decisionActivity>>;

/** Check the signed payer against both saved events before preparing any personal tool call. */
export async function personalToolActivity(identity: DecisionIdentity, activity: ToolActivity,
  turn: StoredEvent, grants: ChatGptGrants | undefined, deadline: number): Promise<ToolActivity> {
  const { turnToken: token } = identity;
  const { conversation } = activity;
  const requesterId = token.requester;
  const reference = savedPlanReference({ conversation, turn }, { requesterId });
  if (!token.useChatGptPlan && !reference) return activity;
  const model = modelForTask('chat_turn');
  const created = conversation.find(isConversationCreated);
  if (!token.useChatGptPlan || !reference || !grants || token.providerId ||
      token.model !== model || !privateChatToken(token) || !created ||
      !ownsChat(created, token)) {
    throw new AuthorityRefused('Personal tool payer mismatch');
  }
  const plan = { confirmed: true, silo: token.silo, memberId: requesterId,
    conversationId: token.conversation, turnId: token.turn, model };
  const currentPlan = grants.confirmSavedPlan;

  /** Recheck a disconnect or relink without renewing credentials or extending the deadline. */
  async function checkConsent(until: number) {
    /** A slow read cannot authorise dispatch after the access check expires. */
    function checkDeadline() {
      if (performance.now() >= until) throw new AuthorityRefused('Tool access check expired');
      return Promise.resolve();
    }
    const current = await currentPlan(plan, checkDeadline);
    if (current !== reference) throw new AuthorityRefused('Personal plan changed');
  }

  /** Keep the usual pause, Stop and IAM checks on every tool dispatch. */
  async function confirm(until: number, needsApproval: boolean, refuseMemoryLoads = false) {
    await checkConsent(until);
    return activity.confirm(until, needsApproval, refuseMemoryLoads);
  }
  await checkConsent(deadline);
  return { ...activity, confirm };
}

/** Keep the authorised request and the creator's identity fixed until the offline send. */
function privateReply(actor: BudgetActor, binding: Binding, call: ModelCall,
  request: ModelAdmissionRequest, plan: PersonalReplyPlan) {
  const { fresh, conversation, turn } = request;
  const { requesterId, assistantId, conversationId, turnId, contextDigest } = call;
  requireActiveConversationTurn(conversation, turnId);
  const admittedAt = queuedPosition(conversation, turn);
  const root = turnRootBinding(actor.state, conversationId, turnId);
  const body = structuredClone(plan.body);

  /** Save a decision and ask the budget actor to enforce Stop without a paid reservation. */
  async function admit(bodyDigest: string) {
    const callId = await personalStepId(actor, call, body.input, fresh.deadline);
    const requestId = randomUUID();
    const modelCall = { ...call, requestId, model: chatGptPlan };
    await actor.checkBudget(modelCall, fresh, admittedAt, root.rootId);
    const details = { requestId, callId, requesterId, assistantId, conversationId, turnId, contextDigest,
      route: 'model', outcome: 'allow', reason: 'chatgpt_plan_allowed' };
    const event = envelope(actor.silo, 'decision-' + requestId, 'decision.recorded', details);
    const command = { event, expectedSequence: 0, historyChecked: true as const,
      deadline: fresh.deadline, checkAccess: fresh };
    const saved = await actor.store.append(command);
    if (saved.status !== 'appended') throw new Error('Decision audit unavailable');
    const dispatch = { callId, decisionId: event.id, bodyDigest, modelCall, ...root };
    await actor.admitDispatch(dispatch, fresh, admittedAt);
    return recordRequestedTools(actor, requestId, event.id, saved.sequence);
  }

  /** Check current membership before keeping a replacement for a possibly single-use token. */
  function confirmRotation() {
    return activeMember(actor.store, binding, requesterId, { requiredRole: 'member' });
  }

  /** Use the same clock that set the original deadline, even after Memory confirmation. */
  function isExpired() {
    return actor.store.clock.now() >= fresh.deadline;
  }

  /** Only the models process supplies the store with a simulated provider. */
  return function reply(grants: ChatGptGrants) {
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
  request: ModelAdmissionRequest) {
  const creation = request.conversation.find(isConversationCreated);
  const { turnToken } = identity;
  if (!creation || creation.event.silo !== actor.silo ||
      conversationEventId(creation.event) !== turnToken.conversation) {
    throw new AuthorityRefused('Personal plan conversation refused');
  }
  const chat = conversationCreatedDataSchema.parse(creation.event.data);
  if (chat.mode !== 'agent_session') throw new AuthorityRefused('Assistant chat required');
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
  sourcePosition: number, deadline: number) {
  const read = { silo: actor.silo, subject: 'conversation-' + parentConversationId,
    type: 'conversation.created', deadline };
  const parent = await readFirstEvent(actor.store, read);
  const group = conversationCreatedDataSchema.parse(parent.event.data);
  if (group.mode !== 'group' || group.conversationId !== parentConversationId ||
      parent.sequence >= sourcePosition) {
    throw new AuthorityRefused('Personal plan parent refused');
  }
  return group.createdBy;
}

/** Match current membership and access to the session's original assistant and payer. */
export async function decisionContext(actor: BudgetActor, binding: Binding,
  identity: DecisionIdentity, access: DecisionContextAccess): Promise<ModelCall> {
  const { computer, turnToken, liveSequence } = identity;
  const { fresh, conversation, turn, resourceType, resourceId, grants } = access;
  const authorisation = memberAuthorisation(binding);
  const permission = await authorisation.check(turnToken.requester, 'member');
  if (binding.silo !== actor.silo) {
    throw new AuthorityRefused('Membership unavailable or refused');
  }
  if (permission.status === 'unavailable') {
    throw new Error('Current authority unavailable');
  }
  if (!permission.allowed) {
    throw new AuthorityRefused('Membership unavailable or refused');
  }
  const readAuthorityHistory = authorityHistoryReader(actor.store, fresh);
  const assistantRead = readAuthorityHistory(`assistant-${computer.assistant}`);
  const authorityRead = currentAuthority(actor.store, binding, turnToken.requester,
    computer.assistant, turnToken.conversation, resourceType, resourceId, fresh, conversation,
    grants, undefined, readAuthorityHistory);
  const [assistants, authority] = await Promise.all([assistantRead, authorityRead]);
  const assistant = assistants.find(isAssistantCreated);
  if (!assistant) {
    throw new Error('Assistant refused');
  }
  const created = conversation.find(isConversationCreated);
  const chat = created && readEventFields(created.event, conversationBinding).data;
  if (!chat || chat.assistantId !== computer.assistant || conversation.some(isConversationClosed))
    throw new Error('Conversation refused');
  const payingGroupId = requirePayingGroupId(turn);
  const source = readEventFields(assistant.event, assistantBinding);
  if (!source.success)
    throw source.error;
  if (source.data.kind === sessionAssistantSchema.shape.kind.enum.team)
  {
    const sharedChild = chat.contextKind === 'shared_child';
    if (!sharedChild && chat.createdBy !== turnToken.requester)
      throw new Error('Private requester refused');
    requireSessionPayer(source.data, chat, payingGroupId);
    fresh.include(`team-${payingGroupId}`);
    await groupMembership(
      actor.store, actor.silo, turnToken.requester, payingGroupId,
        { binding, deadline: fresh.deadline });
  }
  const facts = [computer, turnToken, assistant.sequence, liveSequence,
    turn.sequence, permission.allowed, authority, payingGroupId];
  const contextDigest = sha256HexOfJson(facts);
  return {
    model: turnToken.model,
    payingGroupId,
    priceTableId,
    computerId: computer.computer,
    generation: computer.generation,
    assistantId: computer.assistant,
    requesterId: turnToken.requester,
    conversationId: turnToken.conversation,
    turnId: turnToken.turn,
    threadId: turnToken.thread,
    contextDigest,
  };
}

/** Keep the specific refusal for an absent or unreadable payer on an older start. */
function requirePayingGroupId(turn: StoredEvent)
{
  const payer = readEventFields(turn.event, turnPayer);
  if (!payer.success)
    throw new RequestRefused(
      'Paying group unavailable; ask an Owner or Admin to configure work attribution');
  return payer.data.payingGroupId;
}

/** Keep a shared assistant's spending tied to the same group throughout the session. */
function requireSessionPayer(assistant: z.infer<typeof assistantBinding>,
  chat: z.infer<typeof conversationBinding>, payingGroupId: string)
{
  const sessionInput = {
    conversation: { payingGroupId: chat.payingGroupId },
    assistantKind: assistant.kind,
    assistantPayingGroupId: assistant.payingGroupId,
    memoryEnabled: false,
  };
  const configuration = sessionConfiguration(sessionInput);
  if (configuration.assistantPayerRequired &&
      (!configuration.payerMatchesAssistant || chat.payingGroupId !== payingGroupId))
    throw new RequestRefused('Shared payer binding mismatch');
}

function isAssistantCreated(row: StoredEvent) {
  return row.event.type === 'assistant.created';
}
function isConversationCreated(row: StoredEvent) {
  return row.event.type === 'conversation.created';
}
function isConversationClosed(row: StoredEvent) {
  return row.event.type === 'conversation.closed';
}
