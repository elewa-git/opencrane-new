/**
 * @file Tell the bridge how to treat a computer's report about a turn.
 *
 * Private work ends only after its isolated process exits, and routine starts follow their own
 * checks.
 */
import type { SessionConfigurationInput } from '@opencrane/events-conversations-session/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';

type ReportKind = { type: string; executionMode?: string | undefined;
  senderAttemptId?: string | undefined; conversationId: string };

/** Use the saved session to decide whether a turn must wait for its isolated process to exit. */
export async function needsPrivateExit(store: Pick<EventStore, 'readStream'>, silo: string,
  report: ReportKind) {
  const terminal = report.type === 'agent.turn_completed' || report.type === 'agent.turn_failed';
  if (!terminal || report.executionMode !== 'restricted'
    || report.senderAttemptId !== undefined) {
    return false;
  }
  // Read the saved session and assistant; routine work uses its own ending rules.
  const subject = `conversation-${report.conversationId}`;
  const created = await creationEvent(store, silo, subject, 'conversation.created');
  const session = conversationCreatedDataSchema.parse(created.data);
  if ('routinePreparation' in session && session.routinePreparation !== undefined) {
    return false;
  }
  if (session.mode !== 'agent_session') {
    throw new Error('Assistant session required');
  }
  const assistant = await creationEvent(store, silo,
    `assistant-${session.assistantId}`, 'assistant.created');
  const details = sessionAssistantSchema.parse(assistant.data);
  const input: SessionConfigurationInput = { conversation: session, assistantKind: details.kind,
    requestedMode: report.executionMode, memoryEnabled: true };
  const configuration = sessionConfiguration(input);
  return configuration.process === 'fresh_isolated';
}

/** Recognise a routine start by the saved sender attempt. */
export function isRoutineStartReport(report: ReportKind) {
  return report.type === 'agent.turn_started' && report.senderAttemptId !== undefined;
}
