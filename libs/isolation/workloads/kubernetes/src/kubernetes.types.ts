/** @file Describe computer state and how Server and Ops supply Kubernetes commands. */
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

/** Return only the output that the client must read after a successful command. */
export type QueryResult = {
  /** Read the resource or inventory that kubectl returned as text. */
  stdout: string;
};

/** Send private data through standard input while retaining only diagnostic output. */
export type InputProcess = ChildProcessByStdio<Writable, null, Readable>;

/** Run one command for a personal tool server with optional JSON on standard input. */
export type RunKubectl = (args: string[], input?: string) => Promise<string>;

/** Describe the current Sandbox and any running Pod that belongs to it. */
export interface SandboxState
{
  /** Identify the Sandbox independently of its reusable name. */
  uid: string;
  /** Confirm that both the Sandbox and the matching Pod report readiness. */
  ready: boolean;
  /** Confirm that the Pod has stopped for the current Sandbox generation. */
  suspended: boolean;
  /** Record whether restarting the current template would fail admission, if checked. */
  outdated?: boolean;
  /** Identify the Pod generation that may receive a credential. */
  podUid?: string;
}
