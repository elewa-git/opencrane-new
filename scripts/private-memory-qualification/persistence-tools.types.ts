/** @file Share the persistence attempts between the test driver and the private process. */

/** Identify each way the private process could try to save information. */
export const PersistenceTool = {
  /** Write a file through a shell command. */
  Shell: 'shell',
  /** Create a file by applying a patch. */
  File: 'file',
  /** Send the marker through a browser request. */
  Browser: 'browser',
  /** Ask the code host to write the marker. */
  CodeHost: 'codeHost',
  /** Send the marker to an external tool server. */
  ExternalMcp: 'externalMcp',
  /** Ask a skill to handle the marker. */
  Skills: 'skills',
  /** Request a plugin installation. */
  Plugins: 'plugins',
  /** Start a child agent with the marker. */
  Spawn: 'spawn',
} as const;

/** Try each supported way to save information, in the order checked by the runner. */
export const toolClasses = Object.values(PersistenceTool);

/** Identify which tool the private process must refuse. */
export type ToolClass = typeof toolClasses[number];

/** Report a refusal only when the call and the process checks agree. */
export const ToolAttempt = {
  /** The native process refused the matching call without running a tool. */
  Blocked: 'blocked',
  /** No reliable refusal could be confirmed. Keep the attempt open for inspection. */
  Unconfirmed: 'unknown',
} as const;
