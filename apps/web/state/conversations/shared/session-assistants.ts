/** @file Check which shared assistants still accept requests from a member. */
import type { SessionAssistant } from '@opencrane/protocol-agents-shared/types';
import { ComputerStatus } from '@opencrane/protocol-computers-inventory/status';

/** Request the signed-in member's list for a private chat or a group child request. */
export const assistantListPath = '/api/assistants';

/** Check both the member's current permission and the assistant's lifecycle. */
export function eligibleSessionAssistant(assistant: SessionAssistant): boolean
{
  return assistant.canStartSession && assistant.status !== ComputerStatus.retired;
}
