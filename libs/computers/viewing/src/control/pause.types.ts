import type { ComputerControl } from '@opencrane/auth/computer-summary';
import type { takeoverPausingDataSchema, takeoverPausedDataSchema,
  takeoverFailedDataSchema } from '@opencrane/events-computers-viewing/control';
import type { z } from 'zod';
import type { StopExecution } from './options.types.ts';

/** Check the binding before using a control request for any transition. */
export type Control = Exclude<ComputerControl, { phase: 'unverified' }>;

/** Keep the live bridge epoch with the supervisor reply received on that connection. */
export type PauseEvidence = {
  bridgeEpoch: string;
  report: Awaited<ReturnType<StopExecution>>;
};

/** Keep one original deadline for each takeover across bridge connections. */
export type ObservedDeadline = {
  takeoverId: string;
  deadline: number;
};

/** Append only if the computer still has the position observed before checking the request. */
export type PauseObservation = {
  control: Control;
  position: number;
};

/** A request can progress to a complete pause or fail because time ran out. */
export const PausePhase = {
  /** The member has asked the computer to stop working. */
  Requested: 'requested',
  /** The supervisor has stopped the executor. */
  Pausing: 'pausing',
  /** The same supervisor has confirmed that the desktop is idle. */
  Paused: 'paused',
  /** The request expired before the computer could confirm the pause. */
  Failed: 'failed',
} as const;

/** Bind each saved outcome to the fields in its event contract. */
export type PauseData = {
  [PausePhase.Pausing]: z.output<typeof takeoverPausingDataSchema>;
  [PausePhase.Paused]: z.output<typeof takeoverPausedDataSchema>;
  [PausePhase.Failed]: z.output<typeof takeoverFailedDataSchema>;
};
