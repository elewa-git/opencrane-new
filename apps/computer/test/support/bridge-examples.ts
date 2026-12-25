/** @file Check Computer tests against independent bridge messages and stop receipts. */

import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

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
  /** Identify a successful end to a turn. */
  Completed: 'agent.turn_completed',
  /** Check the final message delivered to the conversation. */
  Message: 'agent.message_completed',
  /** Record one streamed piece of a reply. */
  MessageDelta: 'agent.message_delta',
  /** Request exclusive control using the signed takeover authority. */
  Gate: 'bridge_gate',
  /** Acknowledge that the Computer will no longer accept new work. */
  Accepted: 'bridge_gated',
  /** Confirm the Computer checked the remaining work and grants. */
  Quiet: 'bridge_quiet',
  /** Report that the Computer could not prove everything stopped. */
  Unavailable: 'bridge_unavailable',
  /** Start a file transfer through the same bridge connection. */
  FileBegin: 'file_begin',
  /** Report that the requested private thread is unavailable. */
  PrepareRefused: 'routine_prepare_refused',
  /** Confirm that the local display no longer exposes a personal reply. */
  Cleared: 'private_output_cleared',
  /** Report an allowed command on an ordinary workspace. */
  CommandRan: 'agent.command_ran',
} as const;

/** Match the reason saved when an admitted turn could not finish. */
export const FailureExample = {
  /** Refuse an attempt to run a local tool during a restricted turn. */
  RestrictedTool: 'restricted_tool_refused',
  /** The native model failed independently of a stop request. */
  Model: 'model_error',
  /** The bridge observed an interruption after a stop request. */
  Interrupted: 'stop_interrupted',
} as const;

/** Ask the bridge for a private thread with no access to the ordinary executor. */
export const restrictedExecution = 'restricted';

/** Run an ordinary task without supplying saved memories. */
export const memoryFreeExecution = 'memory_free';

/** Distinguish a verified stop from a stop with remaining desktop processes. */
export const QuietProof = {
  /** All observed work has stopped. */
  Complete: 'complete',
  /** The supervisor cannot confirm that all work has stopped. */
  Unavailable: 'unavailable',
} as const;

/** Only messages with a sequence number can be acknowledged. */
export const sequencedReport = z.object({ sequence: z.int() });

const namedReport = sequencedReport.extend({ type: z.string(), text: z.optional(z.string()) });

/** Check the report fields and keep every other key for the tests that look for leaked data. */
export const bridgeReport = namedReport.catchall(messageJsonSchema);

/** Read the whole bridge report before acknowledging it or checking its contents. */
export function readBridgeReport(bytes: Buffer)
{
  const text = bytes.toString();
  return bridgeReport.parse(JSON.parse(text));
}
