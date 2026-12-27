/** @file Describe the checks and budget writer supplied for a saved night. */
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { ProviderSecrets } from '@opencrane/secrets-files/provider-secrets.types';

/** Supply the checks for one allowance without starting the assistant. */
export type MaintenanceAdmission = {
  /** Write the allowance once, using the same event store and silo as the request. */
  actor: BudgetActor;
  /** Check the selected route with the provider credentials available in this installation. */
  secrets: ProviderSecrets | undefined;
  /** Refuse an allowance when managed model calls are disabled. */
  managedCalls: boolean;
  /** Return a final check of the installation’s permission to prepare nightly work. */
  qualification: (silo: string) => Promise<{
    /** Recheck the installation immediately before the budget writer commits. */
    confirm: () => void;
  }>;
};
