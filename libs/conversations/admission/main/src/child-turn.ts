/** @file Admit the first turn of a side conversation using the allowance its requester approved. */
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import type { ExecutionMode, RequestedMode } from './admission.types.ts';
import type { ChildTurnContext, ChildTurnData, ChildTurnInput } from './child-turn.types.ts';
import { ReportRejected } from '@opencrane/conversations-turns/report-rejected';

/** Match the saved start to the requester, thread and computer before assigning a payer. */
export async function admitChildTurn(context: ChildTurnContext, data: ChildTurnData,
  mode: ExecutionMode, requested: RequestedMode, input: ChildTurnInput) {
  const configuration = sessionConfiguration({
    conversation: { contextKind: 'shared_child' }, memoryEnabled: false,
  });
  if (input.messageId !== undefined || input.rootId !== undefined ||
      input.senderAttemptId !== undefined || mode !== configuration.executionMode ||
      requested !== undefined) {
    throw new ReportRejected('Child start binding changed');
  }
  const child = await context.childStart();
  if (child.requesterId !== data.requesterId ||
      child.conversationId !== data.conversationId || child.turnId !== data.turnId ||
      child.threadId !== data.threadId || child.computerId !== context.computerId ||
      child.assistantId !== context.assistantId) {
    throw new ReportRejected('Child start binding changed');
  }
  data.rootId = child.rootId;
  data.payingGroupId = child.payingGroupId;
  data.model = child.model;
  data.providerId = child.providerId;
  data.bindingSequence = child.bindingSequence;
  data.sharingClass = configuration.sharingClass;
  return { payer: child.payingGroupId, fresh: child.fresh,
    confirmBudget: child.fresh, deadline: child.deadline };
}
