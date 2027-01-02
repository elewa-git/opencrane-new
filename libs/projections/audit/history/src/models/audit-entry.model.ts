/** @file Describe a saved history row as it comes back from the audit table. */

import type { z } from 'zod';

/** Name every column that the history reads. The saved details are checked before use. */
export type Entry = {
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
  metadata: z.core.util.JSONType;
  /** Name the kind of event. */
  event_type: string | null;
  /** Replace the internal event id for rows that must hide it. */
  public_id: string | null;
  /** Hold the answer of a permission check. */
  decision: string | null;
  /** Identify the exact context that the decision covered. */
  context_digest: string | null;
};
