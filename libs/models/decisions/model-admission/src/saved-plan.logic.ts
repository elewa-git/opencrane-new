/**
 * @file
 * Find out whether a member chose their own ChatGPT plan for a turn.
 *
 * The choice is saved with the message and again with the turn. Both must agree, so nothing sent
 * later can change who pays.
 */
import { isScheduledTurn } from '@opencrane/authz-turns/origin';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';
import { queuedMessage } from '@opencrane/models-decisions-activity/queued-message';
import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { chatTask } from '@opencrane/models-routing';
import type { ModelCall } from '@opencrane/budgets-replay/types';
import { messageEvidence } from '@opencrane/models-decisions-conversation/summary';
import { PrincipalKind } from '@opencrane/events-envelope';

import type { DecisionIdentity } from './decision-identity.schema.ts';
import type { ModelAdmissionRequest } from './models/decision-access.model.ts';

/** Only the owner's private chat may use a personal subscription. */
export function privateChatToken(turn: DecisionIdentity['turnToken'])
{
  return !turn.sharingClass && turn.task === chatTask && !isScheduledTurn(turn.conversation);
}

/** Read only the plan reference from a saved message or turn. */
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
export function savedPlanReference(request: Pick<ModelAdmissionRequest, 'conversation' | 'turn'>,
  call: Pick<ModelCall, 'requesterId'>, plan?: ChatGptPlanConfirmation)
{
  const message = queuedMessage(request.conversation, request.turn);
  const reference = planReference(request.turn);
  const queued = message && planReference(message);
  if (queued !== reference || (message && plan)) {
    throw new AuthorityRefused('Turn payer changed');
  }
  if (reference !== undefined && (message?.event.principal?.kind !== PrincipalKind.Human ||
      message.event.principal.id !== call.requesterId)) {
    throw new AuthorityRefused('Personal plan requester mismatch');
  }
  return messagePostedDataSchema.shape.chatGptPlanRef.parse(reference);
}
