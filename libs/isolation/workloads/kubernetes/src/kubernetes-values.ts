/**
 * @file Keep Kubernetes names shared by the computer and personal tool clients in one place.
 */

/** Match the kind in a cluster reply before using its contents. */
export const ResourceKind = {
  /** Identify the computer that owns a Pod and its home volume. */
  Sandbox: 'Sandbox',
  /** Associate a computer with the assistant that requested it. */
  Claim: 'SandboxClaim',
  /** Identify the running process that can receive credentials. */
  Pod: 'Pod',
  /** Identify the controller for an individual personal tool server. */
  StatefulSet: 'StatefulSet',
  /** Include the original resource version and UID when requesting deletion. */
  DeleteOptions: 'DeleteOptions',
} as const;

/** Request the desired computer mode and compare it with the observed setting. */
export const SandboxMode = {
  /** Start or resume the computer. */
  Running: 'Running',
  /** Stop the Pod while keeping the home volume. */
  Suspended: 'Suspended',
} as const;

/** Apply the same namespace restrictions to command arguments and deletion paths. */
export const namespacePattern = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/u;

/** Wait between successive checks while a claim starts or a tool server stops. */
export const pollIntervalMs = 100;

/** Use the claim version that the installed Sandbox controller accepts. */
export const claimApiVersion = 'extensions.agents.x-k8s.io/v1beta1';

/** Mark a claim and its Pod with the assistant they belong to. */
export const assistantLabel = 'sandbox.users.io/assistant';

/** Mark a claim, its Pod and its home volume with the computer they belong to. */
export const computerLabel = 'sandbox.users.io/computer';

/** Name the volume that keeps a computer's files while its Pod is stopped. */
export const homeVolume = 'home';

/** Kubernetes writes a true condition as this text. */
export const confirmed = 'True';
