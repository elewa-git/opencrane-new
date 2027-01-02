/** @file Keep transcript receipts compatible with independently recorded event names. */
import { assert, it } from 'vitest';

import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';

const recordedNames = {
  Created: 'conversation.created',
  Posted: 'message.posted',
  Archived: 'conversation.archive_set',
  Read: 'conversation.read_advanced',
  Closed: 'conversation.closed',
  FileUploaded: 'file.uploaded',
  FileRejected: 'file.rejected',
  FileChanged: 'agent.file_changed',
  ToolStarted: 'agent.tool_call_started',
  ToolFinished: 'agent.tool_call_finished',
  NativeConsentRefused: 'agent.native_consent_refused',
  CommandRan: 'agent.command_ran',
  TurnStarted: 'agent.turn_started',
  StopRequested: 'agent.turn_stop_requested',
  TurnCompleted: 'agent.turn_completed',
  TurnFailed: 'agent.turn_failed',
  OutputLost: 'agent.output_lost',
  DecisionRecorded: 'decision.recorded',
  MessagePart: 'agent.message_delta',
  AssistantMessage: 'agent.message_completed',
};

/** Preserve the names used to read existing transcripts and pending receipts. */
function confirmsRecordedNames()
{
  assert.deepEqual(ConversationEvent, recordedNames);
}

it('recognises each saved conversation change used by Web', confirmsRecordedNames);
