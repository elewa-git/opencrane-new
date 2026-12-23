import { SessionAssistantStatus, type SessionAssistant } from '@opencrane/protocol';

/** Request the signed-in member's list for a private chat or a group child request. */
export const assistantListPath = '/api/assistants';

/** Check both the member's current permission and the assistant's lifecycle. */
export function eligibleSessionAssistant(assistant: SessionAssistant): boolean
{
  return assistant.canStartSession && assistant.status !== SessionAssistantStatus.retired;
}
