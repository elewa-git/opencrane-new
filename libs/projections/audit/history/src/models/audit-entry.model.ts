/** @file Describe a saved history row as it comes back from the audit table. */

/** Keep the ids that join a row to its evidence. Other columns are checked when they are read. */
export interface Entry extends Record<string, unknown> {
  /** Identify the event behind this row. Some rows must show `public_id` instead. */
  event_id: string;
  /** Locate the event in the event log. */
  position: string | number;
  /** Join events about the same requested action. */
  request_id: string | null;
  /** Join events about the same permitted action. */
  permit_id: string | null;
  /** Join an action to the approval it needed. */
  approval_id: string | null;
  /** Name the chat in which the action happened. */
  conversation_id: string | null;
  /** Name the turn that asked for the action. */
  turn_id: string | null;
  /** Name the member on whose behalf it was requested. */
  requester_id: string | null;
  /** Hold the details that administrators may see. */
  metadata: unknown;
}
