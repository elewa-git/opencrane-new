/** @file Describe the tool change a caller checked before asking Tool review to save it. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';

/** Identify an attempted change and the last event the caller observed. */
interface ToolCommandReference
{
  /** Use the same identifier when recovering a lost reply. */
  commandId: string;
  /** Refuse the write if the server stream moved after the caller read it. */
  expectedSequence: number;
}

/** Keep the proposed change together with the history and checks that support it. */
export interface CheckedToolChange
{
  /** Identify the tool server whose policy or registration is changing. */
  serverId: string;
  /** Save these validated event fields without adding credentials to the record. */
  payload: EventPayload;
  /** Supply the original command identity and expected stream position. */
  command: ToolCommandReference;
  /** Load the server history before starting the short administrator access check. */
  rows: StoredEvent[];
  /** Permit a new write only when the caller's operation-specific checks passed. */
  valid: boolean;
  /** When supplied, require publication before this UTC time in milliseconds. */
  expiresAt?: number;
}

/** Match an append acknowledgement to the exact administrative choice that produced it. */
export interface SavedToolChange
{
  /** Keep the original request and the history checked before the write. */
  change: CheckedToolChange;
  /** Match the saved event to the operation the administrator requested. */
  type: typeof ToolReviewEventType[keyof typeof ToolReviewEventType];
  /** Read this position to check the stored actor and payload before issuing a receipt. */
  sequence: number;
}
