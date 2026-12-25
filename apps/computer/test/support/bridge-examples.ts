/** @file Check Computer reports, execution settings and stop receipts. */

import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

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
