/** @file Describe the Server process started by startup, shutdown and recovery tests. */

import type { spawn } from 'node:child_process';

/** Distinguish an ordinary exit from termination by a signal and retain the observation time. */
export interface ServerExit {
  /** Report the exit code, or null when a signal stopped the process. */
  code: number | null;
  /** Name the terminating signal, or null for an ordinary exit. */
  signal: NodeJS.Signals | null;
  /** Record when the parent received the exit event, in Unix milliseconds. */
  exitedAtMs: number;
}

/** Choose how much diagnostic information a failed shutdown may expose. */
export const ProcessOutput = {
  /** Report only the exit status and recognised shutdown stage. */
  ExitOnly: 'exit-only',
} as const;

/** Give a test control of the child process only after its health endpoint answers. */
export interface RunningServer {
  /** Send operating system signals directly to the spawned Server. */
  child: ReturnType<typeof spawn>;
  /** Wait for the child to exit and inspect how it stopped. */
  exited: Promise<ServerExit>;
  /** Use this loopback port for test requests. */
  port: number;
  /** Read the standard output collected so far. */
  stdout: () => string;
  /** Stop Server and optionally restrict failure detail to safe exit information. */
  stop: (output?: typeof ProcessOutput.ExitOnly) => Promise<void>;
}
