/** @file Keep the Computer handover examples independent of Server’s decision to stop work. */

/** Read the conversation that owns the turn being interrupted. */
export const chatSubject = 'conversation-chat';

/** Follow control changes on the assistant’s Computer. */
export const computerSubject = 'computer-assistant';

/** Request control on behalf of the person who started this turn. */
export const controlRequested = 'requester_requested';

/** Identify evidence from the supervisor that stopped the executor. */
export const executorStop = 'executor_stop';

/** Keep a receipt for a quiet bridge distinct from an executor stop receipt. */
export const bridgeQuiet = 'bridge_quiet';

/** Refuse control when the Computer did not prove it had stopped in time. */
export const controlTimeout = 'pause_timeout';

/** Distinguish the steps a caller can see while waiting to take over. */
export const ControlPhase = {
  /** Keep work blocked until the Computer replies. */
  Requested: 'requested',
  /** Wait for evidence that the Computer is quiet. */
  Pausing: 'pausing',
  /** Allow the handover to continue once all required evidence arrives. */
  Paused: 'paused',
  /** Record a request that ended without handing over control. */
  Failed: 'failed',
  /** Reject a reply that does not match the pending request. */
  Unverified: 'unverified',
} as const;

/** Identify the saved changes used to rebuild a handover. */
export const TakeoverRecord = {
  /** Tell the Computer which turns the request affects. */
  Requested: 'takeover.requested',
  /** Record the supervisor’s response before all activity has stopped. */
  Pausing: 'takeover.pausing',
  /** Record enough evidence to continue the handover. */
  Paused: 'takeover.paused',
  /** End a request that could not be confirmed in time. */
  Failed: 'takeover.failed',
} as const;
