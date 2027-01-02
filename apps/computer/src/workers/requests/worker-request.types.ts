/** @file Describe the trusted connection and approval required by one worker request. */

/** Identify the executor connection that owns the operation. */
export type Binding = Readonly<{
  /** Executor assigned by the supervisor. */
  executorId: string;
  /** Silo that issued this binding. */
  siloId: string;
  /** Person whose request is being checked. */
  personId: string;
  /** Computer running this executor. */
  computerId: string;
  /** Registered process on this connection. */
  processId: string;
  /** Computer generation that must still be active. */
  generation: number;
}>;
/** Bind one approved operation and its destination to an executor connection. */
export type Registration = Binding & Readonly<{
  /** Codex thread that requested the operation. */
  threadId: string;
  /** Tool invocation covered by this approval. */
  toolCallId: string;
  /** Turn that owns the request. */
  turnId: string;
  /** Unique operation and workspace name. */
  operationId: string;
  /** Digest of the exact arguments, working directory and saved input. */
  operationDigest: string;
  /** Approved destination host. */
  host: string;
  /** Approved destination port. */
  port: number;
  /** Time in milliseconds after which the approval expires. */
  expiresAt: number;
}>;
/** Look up a current registration by its trusted connection binding. */
export type Lookup = (binding: Binding) => {
  /** Expected operation and approval lifetime. */
  registration: Registration;
  /** Saved operation input for the registered request. */
  input: string;
  // Claim this exact registration atomically, only while it is current and unused.
  // Share its consumed state across every lookup and connection; never reset it on retry.
  /** Claim this registration once before returning the plan. */
  consume: () => boolean;
} | undefined;
