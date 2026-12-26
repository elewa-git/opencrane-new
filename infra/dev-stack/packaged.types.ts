/** @file Describe how an installer identifies its release, Helm revision and setup Job. */
import type { HostCheckRecord } from './package-hosts.ts';

/** Remember which worktree can change an installed package or remove its namespace. */
export type PackageOwner = {
  /** Require the checkout that originally prepared this slot. */
  worktree: string;
  /** Keep separate development installations from sharing a release. */
  slot: string;
  /** Reject operations if the selected Kubernetes context changes. */
  context: string;
  /** Limit the operator to the namespace prepared for the slot. */
  namespace: string;
  /** Detect deletion and recreation of a namespace with the same name. */
  namespaceUid: string;
  /** Identify the Helm installation in this namespace. */
  release: string;
  /** Record when this worktree last confirmed the namespace was still in use. */
  heartbeatAt: string;
  /** Identify Helm's first release Secret even after upgrades or rollback. */
  releaseSecretUid?: string;
  /** Match the random installation label saved before Helm starts. */
  installId?: string;
  /** Retain the last check of each eligible host and its override, if any. */
  hostPreflight?: HostCheckRecord;
};

/** Inspect each Helm revision for a deployed or unfinished release. */
export type RevisionState = {
  /** Keep the exact Helm status when checking whether an update can start. */
  status: string;
};

/** Decide whether the initial setup Job has completed or failed. */
export type JobCondition = {
  /** Identify the condition reported by Kubernetes. */
  type: string;
  /** Require an affirmative condition before treating it as final. */
  status: string;
};
