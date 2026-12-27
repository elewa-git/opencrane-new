/** @file Describe the settings that Ops supplies when it starts the computer watcher. */
import type { JetStreamRecoveryReporter } from '@opencrane/handlers-recovery/types';

/** Choose which installation to watch, when to pause idle computers and when to stop. */
export type ComputerWatchOptions = {
  /** Ignore events that belong to any other installation. */
  silo: string;
  /** Pause a ready computer after this many milliseconds without activity. */
  idleMs: number;
  /** Stop the watcher after the checks already running have finished. */
  signal: AbortSignal;
  /** Report interrupted event reads and their recovery to the worker. */
  reportRecovery?: JetStreamRecoveryReporter;
};
