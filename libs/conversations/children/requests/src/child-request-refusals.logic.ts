/**
 * @file Name the ways a side conversation request can be turned down.
 *
 * Routes use the class to choose a reply. The recovery worker uses it to decide whether to try
 * again or record a failure.
 */
import { ChatConflict } from '@opencrane/conversations-writes';

/** Tell the caller why a side conversation request cannot continue. */
export const ChildRequestMessage = {
  /** Either the parent or the side conversation has closed. */
  Closed: 'Conversation closed',
  /** The saved source or the approved choices differ from the retry. */
  Changed: 'Child request changed',
} as const;

/** Refuse a request the member may not make. The reply does not say which check failed. */
export class ChildRequestRefused extends ChatConflict {}

/** Refuse a request because the parent or side conversation has closed. */
export class ChildRequestClosed extends ChatConflict {}

/** Refuse a request that no longer matches the saved choices or the current state. */
export class ChildRequestChanged extends ChatConflict {}

/** Report that another change was saved first. The same request may succeed if tried again. */
export class ChildRequestRace extends ChildRequestChanged {}

/** Refuse to continue after a recorded failure until the requester asks for a retry. */
export class ChildRequestFailed extends ChatConflict {}

/** Decline the request without revealing which parent record was missing. */
export function refused(): never
{
  throw new ChildRequestRefused('Child request unavailable');
}
