/**
 * @file
 * Decide which later events end a decision that is still being checked.
 *
 * A decision reads its history first and checks access afterwards. These rules tell the second step
 * whether an event saved in between makes the first reading unsafe to use.
 */
import { computerStream } from '@opencrane/events-computers/lifecycle';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { ChatStream } from '@opencrane/events-conversations/identity';
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { MemoryContextEventType } from '@opencrane/events-memory-context/values';
import { memoryContextRecordedDataSchema } from '@opencrane/events-memory-context';
import { FileEventType } from '@opencrane/events-files/names';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { closesDecisionTurn, turnIdSchema } from '@opencrane/conversations-turns';
import { invalidatesApproval } from '@opencrane/tools-approval-withdrawal/invalidation';
import { outputReportTypes } from '@opencrane/authz-checks/access-changes';

/** List conversation events that never affect a decision in progress. */
const harmlessConversationTypes: readonly string[] = [
  FileEventType.Uploaded,
  FileEventType.Rejected,
  FileEventType.Delivered,
  ConversationEventType.MessagePosted,
  ComputerReportType.TurnStarted,
  ...outputReportTypes,
];

const memoryAction = memoryContextRecordedDataSchema.shape.action;

const memoryTurn = turnIdSchema.extend({
  // A pass that forbids new loads still checks this turn when the action is missing.
  action: memoryAction.optional().catch(undefined),
});

/** Never coerce another turn's identifier into a match. */
export function savedTurnId(event: EventEnvelope)
{
  const turn = readEventFields(event, turnIdSchema);
  return turn.data?.turnId;
}

/** Refuse old passes when a recall adds references after their history was read. */
function memoryChanged(event: EventEnvelope, turnId: string, refuseMemoryLoads: boolean)
{
  const saved = readEventFields(event, memoryTurn);
  if (!saved.success)
    return false;
  const { action } = saved.data;
  const terminal = action === memoryAction.enum.invalidated || action === memoryAction.enum.ended;
  return (terminal || refuseMemoryLoads) && saved.data.turnId === turnId;
}

/** Stop a decision when a later event invalidates the facts checked for this turn. */
export function changesDecisionActivity(event: EventEnvelope, turnId: string, needsApproval: boolean,
  refuseMemoryLoads = false)
{
  if (event.subject.startsWith(`${computerStream}-`))
  {
    const turnActivity = event.type === ComputerTurnEventType.Started ||
      event.type === ComputerTurnEventType.Closed;
    return !turnActivity || savedTurnId(event) === turnId;
  }
  if (event.subject.startsWith(`${ChatStream.Participation}-`))
    return event.type === ConversationEventType.Closed;
  if (needsApproval && invalidatesApproval(event, turnId))
    return true;
  if (closesDecisionTurn(event, turnId))
    return true;
  if (event.type === MemoryContextEventType.Recorded)
    return memoryChanged(event, turnId, refuseMemoryLoads);
  if (harmlessConversationTypes.includes(event.type))
    return false;
  return event.type !== ComputerReportType.TurnCompleted &&
    event.type !== ComputerReportType.TurnFailed &&
    event.type !== ConversationEventType.TurnStopRequested;
}
