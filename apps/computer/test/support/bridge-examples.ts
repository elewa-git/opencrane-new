/** @file Check Supervisor tests against independent bridge messages and stop receipts. */

import { z } from 'zod';

/** Select the wire messages exchanged while a test starts and stops a Computer. */
export const BridgeExample = {
  /** Replay from the sequence number supplied by the client. */
  Resume: 'resume',
  /** Admit a reported turn with a new short-lived credential. */
  Acknowledge: 'ack',
  /** Request one turn on this Computer. */
  Turn: 'turn',
  /** Ask the bridge to interrupt a particular turn. */
  Stop: 'stop',
  /** Reserve a private thread for a routine. */
  Prepare: 'routine_prepare',
  /** Identify the reserved thread in the bridge response. */
  Prepared: 'routine_prepared',
  /** Identify a turn awaiting acknowledgement. */
  Started: 'agent.turn_started',
  /** Check that a failed launch was reported. */
  Failed: 'agent.turn_failed',
} as const;

/** Ask the bridge for a private thread with no access to the ordinary executor. */
export const restrictedExecution = 'restricted';

/** Distinguish a verified stop from a stop with remaining desktop processes. */
export const QuietProof = {
  /** All observed work has stopped. */
  Complete: 'complete',
  /** The supervisor cannot confirm that all work has stopped. */
  Unavailable: 'unavailable',
} as const;

/** Only messages with a sequence number can be acknowledged. */
export const sequencedReport = z.object({ sequence: z.int() });
