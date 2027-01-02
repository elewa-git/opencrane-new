/** @file Describe how the worker learns that the dispatcher is ready, failing or recovering. */
import type { JetStreamRecoveryReporter } from '@opencrane/handlers-recovery/types';

/** Let the worker react as the dispatcher starts, fails or loses its connection. */
export type DispatchHooks = {
  /** Start the job workers once the subscriptions are checked and before the first event. */
  ready?: () => Promise<void>;
  /** Learn of a failure before the database lock is released. */
  failed?: () => void;
  /** Report retries while the event store is unavailable. */
  reportRecovery?: JetStreamRecoveryReporter;
};
