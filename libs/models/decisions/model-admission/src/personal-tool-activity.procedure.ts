/**
 * @file
 * Keep checking a personal plan while its turn uses tools.
 *
 * Members can disconnect or change their plan at any time. Every tool call made on that plan checks
 * it again before anything is sent.
 */
import { chatTask } from '@opencrane/events-models-providers/turn-binding';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';
import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import type { decisionActivity } from '@opencrane/models-decisions-activity';
import { modelForTask } from '@opencrane/models-routing';

import type { DecisionIdentity } from './decision-identity.schema.ts';
import { conversationBinding, isConversationCreated } from './decision-context.ts';
import { privateChatToken, savedPlanReference } from './saved-plan.logic.ts';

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
  turn: StoredEvent, grants: ChatGptGrants | undefined, deadline: number): Promise<ToolActivity>
{
  const { turnToken: token } = identity;
  const { conversation } = activity;
  const requesterId = token.requester;
  const reference = savedPlanReference({ conversation, turn }, { requesterId });
  if (!token.useChatGptPlan && !reference) return activity;
  const model = modelForTask(chatTask);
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
