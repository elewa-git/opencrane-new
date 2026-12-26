/** @file Define the only reply the executor may send for an attempted worker start. */

/** Refuse both missing registrations and disallowed commands without exposing arguments. */
export const workerDisabled = {
  /** Report an application failure in the JSON-RPC server error range. */
  code: -32000,
  /** Keep the same explanation for every refused worker start. */
  message: 'worker_execution_disabled',
} as const;

/** Match the refusal to the request without echoing a command or its credentials. */
export interface WorkerRefusal {
  /** Preserve a string identifier or a safe integer supplied by the caller. */
  id: string | number;
  /** Explain that this Computer cannot launch a worker. */
  error: typeof workerDisabled;
}
