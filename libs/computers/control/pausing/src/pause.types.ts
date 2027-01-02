/** @file Bind each pause outcome to its checked request, evidence and event fields. */
import type { z } from 'zod';

import type { ComputerControlPhase } from '@opencrane/auth-computers/control-phase';
import type { ComputerControl } from '@opencrane/auth-computers/models/computer-control';
import type {
  takeoverFailedDataSchema, takeoverPausedDataSchema, takeoverPausingDataSchema,
} from '@opencrane/events-computers-control/control';

import type { StopExecution } from './options.types.ts';

/** Check the binding before using a control request for any transition. */
export type Control = Exclude<ComputerControl, {
  /** A history that cannot be verified must never authorise a transition. */
  phase: typeof ComputerControlPhase.Unverified;
}>;

/** Keep the live bridge epoch with the supervisor reply received on that connection. */
export type PauseEvidence = {
  /** Identify the bridge connection that collected this report. */
  bridgeEpoch: string;
  /** Check this reply against the supervisor receipt schema before using it. */
  report: Awaited<ReturnType<StopExecution>>;
};

/** Keep one original deadline for each takeover across bridge connections. */
export type ObservedDeadline = {
  /** Use this observation only for the same request. */
  takeoverId: string;
  /** Measure the latest allowed completion time on the monotonic clock. */
  deadline: number;
};

/** Append only if the computer still has the position observed before checking the request. */
export type PauseObservation = {
  /** Bind the receipt to the request read from the Computer stream. */
  control: Control;
  /** Reject a write if the Computer stream has changed since this position. */
  position: number;
};

/** Bind each saved outcome to the fields in its event contract. */
export type PauseData = {
  /** Record proof that the executor stopped, without claiming the desktop is idle. */
  [ComputerControlPhase.Pausing]: z.output<typeof takeoverPausingDataSchema>;
  /** Record that the same supervisor also confirmed an idle desktop. */
  [ComputerControlPhase.Paused]: z.output<typeof takeoverPausedDataSchema>;
  /** Record the timeout against the original request. */
  [ComputerControlPhase.Failed]: z.output<typeof takeoverFailedDataSchema>;
};
