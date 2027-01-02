/** @file Describe computer state and how Server and Ops supply Kubernetes commands. */
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

import type { SandboxMode } from './kubernetes-values.ts';

/** Restrict mode changes to the settings the Sandbox controller accepts. */
export type OperatingMode = typeof SandboxMode[keyof typeof SandboxMode];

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

/** Preserve every JSON field when sending a retained resource back to Kubernetes. */
export type KubernetesValue =
  | string
  | number
  | boolean
  | null
  | KubernetesValue[]
  | KubernetesResource;

/**
 * Carry the controller's extra fields through a replacement.
 * Inventory readers can omit optional fields that the API did not supply.
 */
export type KubernetesResource = {
  /** Read one property or leave it absent when the controller omitted it. */
  [field: string]: KubernetesValue | undefined;
};
