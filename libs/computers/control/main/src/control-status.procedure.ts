/** @file Show members who has control of a computer without revealing another person's work. */
import { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { readyIdentity } from '@opencrane/computers-control-leases/commands';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import { chatAccess } from '@opencrane/conversations-participation/access';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

import type { takeComputer } from './computer-control-facts.logic.ts';
import { loadControl } from './takeover.ts';

/** No one currently has control of the Computer in this conversation. */
const noControl = 'none';

/** Only a conversation with an assistant has a Computer to control. */
const notApplicable = 'not_applicable';

/** The current conversation can show details of its own control request. */
const currentChat = 'this_conversation';

/** Another conversation is using the Computer. Keep its details private. */
const otherWork = 'other_work';

/** Offer the requester the option to take control. */
const requestControlOption = 'request';

/** Show control status while keeping the requester’s private fields separate. */
export async function controlStatus(options: ChatOptions, memberId: string,
  conversationId: string, requestsEnabled: boolean)
{
  const loaded = await loadControl(options, conversationId, '');
  const { chat, computer, accessOptions, deadline } = loaded;
  const control = computer?.control;
  const privateFields = await requesterFields(options, control, memberId, conversationId, deadline);
  const access = { memberId, conversationId };
  await chatAccess(accessOptions, access);
  const eligibleActions: (typeof requestControlOption)[] = [];
  if (requestsEnabled && canRequest(chat, computer, memberId))
    eligibleActions.push(requestControlOption);
  const phase = control?.phase ?? noControl;
  const status = chat.created?.['mode'] === ConversationMode.Assistant ? phase : notApplicable;
  const sameChat = !control || (control.phase !== ComputerControlPhase.Unverified &&
    control.conversationId === conversationId);
  const scope = sameChat ? currentChat : otherWork;
  const reason = controlReason(control);
  return { status, controlPosition: control?.position ?? 0, reason, scope, eligibleActions,
    ...privateFields };
}

/** Show a reason from the saved request only when the Computer state can be verified. */
function controlReason(control: ComputerSummary['control'])
{
  if (!control)
    return noControl;
  if (control.phase === ComputerControlPhase.Unverified)
    return ComputerControlPhase.Unverified;
  return control.reason;
}

/** Offer control only for a ready computer and the latest human requester. */
function canRequest(chat: ChatFacts, computer: ReturnType<typeof takeComputer> | undefined,
  memberId: string)
{
  if (computer?.lifecycle?.event.type !== computerReady)
    return false;
  const ready = readyIdentity.safeParse(computer.lifecycle.event.data);
  return ready.success && !computer.control && !chat.conversationClosed &&
    chat.latestHuman?.authorId === memberId;
}

/** Limit details of affected turns to the member who requested control. */
async function requesterFields(options: ChatOptions, control: ComputerSummary['control'],
  memberId: string, conversationId: string, deadline: number)
{
  if (!control || control.phase === ComputerControlPhase.Unverified || control.requesterId !== memberId)
    return {};
  const affectedTurnIds: string[] = [];
  for (const turnId of control.affectedTurnIds) {
    const turn = await readChatFacts(options.store, options.silo, conversationId, turnId,
      undefined, undefined, deadline);
    if (turn.message?.authorId === memberId)
      affectedTurnIds.push(turnId);
  }
  return { commandId: control.commandId, affectedTurnIds };
}
