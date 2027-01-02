/** @file Tie the delivery handlers of one Computer to its report acknowledgements. */
import type { memoryBridge } from '../../memory/turns/bridge.ts';
import type { routineBridge } from '../../routines/delivery/routine-bridge.ts';
import type { bridgeRetainedCalls } from '../approvals/bridge-retained-call.ts';
import type { privateOutput } from '../live/private-output.ts';
import type { recallBridge } from '../recall-bridge.ts';
import type { pendingRoutineStarts } from '../routines/routine-start.ts';

/** Keep the handlers for one Computer connection together while acknowledging reports. */
export interface ReportDelivery
{
  /** Find the pending start that must receive this acknowledgement. */
  starts: ReturnType<typeof pendingRoutineStarts>;
  /** Match a recall reply to its original request. */
  recall: ReturnType<typeof recallBridge>;
  /** Release private output only after recording the report. */
  output: ReturnType<typeof privateOutput>;
  /** Route saved Memory requests to this Computer's handler. */
  memory: ReturnType<typeof memoryBridge>;
  /** Match a saved routine start to its authorised turn. */
  routines: ReturnType<typeof routineBridge>;
  /** Keep a waiting tool call available while approval is pending. */
  retained: ReturnType<typeof bridgeRetainedCalls>;
}
