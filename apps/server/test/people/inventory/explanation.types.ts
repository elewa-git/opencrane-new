/** @file Describe which tool access a Server test asks to explain and who is asking. */

import type { ToolAccessExplanation } from '@opencrane/protocol-people-inventory/types';

/** Override one part of the saved tool example without changing the other participants. */
export interface ExplanationRequest
{
  /** Sign in as this account. A reviewer may differ from the requester. */
  sub?: string;
  /** Check the permission of this member. */
  requesterId?: ToolAccessExplanation['requesterId'];
  /** Choose the registered server that publishes the tool. */
  serverId?: ToolAccessExplanation['serverId'];
  /** Choose the assistant that would use the tool. */
  assistantId?: ToolAccessExplanation['assistantId'];
  /** Simulate a request from another site when testing the browser restriction. */
  origin?: string;
  /** Choose the tool whose access rules are being explained. */
  toolName?: ToolAccessExplanation['toolName'];
}
