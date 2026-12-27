/** @file Keep the saved report and its replay status together during Computer admission. */
import type { TurnContext, TurnInput } from '@opencrane/conversations-admission/types';
import type { childRequestStage } from '@opencrane/conversations-children-recovery/hold';

import type { BridgeInput, BridgeOptions } from '../reports/reports.types.ts';

/** Supply only the history and gateway needed to check the first input. */
export type AdmissionOptions = Pick<BridgeOptions, 'store' | 'silo' | 'gatewayCommandUrl'>;

/** Identify the current Computer without carrying its private bearer token. */
export type ReportingComputer = Pick<BridgeInput, 'computerId' | 'assistantId' | 'generation'>;

/** Read the status from the wire event type before making the turn command. */
export type AdmissionReport = Omit<TurnInput, 'status'> & {
  /** Distinguish start reports from a completion or failure. */
  type: string;
};

/** Bind the saved report to the authority and child stage checked for this attempt. */
export interface TurnAttempt
{
  /** Identify the assistant and the silo that owns this Computer. */
  context: TurnContext;
  /** Reuse the saved input and thread when the same report arrives twice. */
  report: AdmissionReport;
  /** Record a start, completion or failure according to the report. */
  status: TurnInput['status'];
  /** Avoid sending the input twice if the original reply was lost. */
  replay: boolean;
  /** Require child admission when this turn belongs to an activated request. */
  stage: Awaited<ReturnType<typeof childRequestStage>>;
}
