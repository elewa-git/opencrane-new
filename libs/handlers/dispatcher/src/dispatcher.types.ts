/** @file Describe the saved dispatcher checkpoints and the report from a subscription upgrade. */
import type { FailedJob } from '@opencrane/handlers-jobs/types';
import type { SubscriptionChange } from '@opencrane/handlers-subscriptions/types';

/** Read the installed subscriptions and last queued event together. */
export type DispatcherState = {
  /** Reject a checkpoint belonging to another installation. */
  silo: string;
  /** Compare the saved subscriptions with the ones registered by the worker. */
  manifest: string;
  /** Read the last queued JetStream position as PostgreSQL bigint text. */
  sequence: string;
};

/** Resume a scan only if its two manifests and target still match. */
export type UpgradeProgress = {
  /** Install these subscriptions once historical jobs are ready. */
  manifest: string;
  /** Retain the original list so a changed installation cannot resume this scan. */
  previous: string;
  /** Stop the history scan at the original dispatcher checkpoint. */
  target: string;
  /** Continue after the last event committed with its jobs. */
  sequence: string;
  /** Carry forward how many historical events matched each changed subscription. */
  counts: SubscriptionChange[];
  /** Continue the job order after the last saved batch. */
  jobs: string;
};

/** Show operators the changes and retained failures after a preview or upgrade. */
export type UpgradeReport = {
  /** Report a different manifest even when only the subscription order changed. */
  manifestChanged: boolean;
  /** List each affected job and the historical events found for it. */
  plan: SubscriptionChange[];
  /** List failed originals without exposing job payloads or diagnostic copies. */
  failedJobs: FailedJob[];
};

/** Bind a history scan to the checked checkpoint and both subscription lists. */
export interface UpgradeScan
{
  /** Count the events for each job added or removed by this upgrade. */
  changes: SubscriptionChange[];
  /** Read history only up to the dispatcher's last saved event. */
  target: number;
  /** Install this manifest when all batches are complete. */
  manifest: string;
  /** Check that the previous manifest is still in use when resuming. */
  previous: string;
  /** Resume committed batches only when applying the upgrade. */
  progress: UpgradeProgress | undefined;
}

/** Check which PostgreSQL processes are connected before upgrading the handler database. */
export type UpgradeSession = {
  /** Treat an unidentified process as a possible writer. */
  backend_type: string | null;
};
