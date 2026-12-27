/** @file Describe provider replies and the registry entries available to the setup forms. */

import type { z } from 'zod';
import type { ProviderChoiceRefusal } from '@opencrane/protocol-models-providers/refusals.types';
import { ProviderStatus } from '@opencrane/protocol-models-providers/settings';
import type {
  providerChangeReceiptSchema,
  providerRegistrySchema,
} from '@opencrane/protocol-models-providers/registry';
import type { TaskRouting } from './provider.types';

/** Distinguish permission loss, a refused operation and an unconfirmed result. */
export const ProviderResult = {
  /** The reply passed the check required by this request. */
  Ok: 'ok',
  /** Require a new sign-in for this member. */
  Access: 'access',
  /** Do not submit another model test without an available price. */
  Unpriced: 'unpriced',
  /** Check whether the refusal concerns the choice or the entire page. */
  Forbidden: 'forbidden',
  /** Ask the administrator to check their entry. */
  Invalid: 'invalid',
  /** The reviewed revision or selection changed. */
  Conflict: 'conflict',
  /** The requested change or connection is missing. */
  NotFound: ProviderStatus.NotFound,
  /** Keep the original command until its outcome can be checked. */
  Failed: 'failed',
} as const;

/** Let the caller decide which failures can safely be retried. */
export type ProviderFailure =
  | {
    /** Distinguish a lost session from a model that lacks a price. */
    kind: typeof ProviderResult.Access | typeof ProviderResult.Unpriced;
  }
  | {
    /** Indicate that the server refused this operation. */
    kind: typeof ProviderResult.Forbidden;
    /** Identify a refused choice when the rest of the page is still available. */
    reason?: ProviderChoiceRefusal;
  }
  | {
    /** Identify entries that need correction, a fresh review or a new selection. */
    kind: typeof ProviderResult.Invalid | typeof ProviderResult.Conflict
      | typeof ProviderResult.NotFound;
  }
  | {
    /** Keep the command for a status check when the outcome is uncertain. */
    kind: typeof ProviderResult.Failed;
    /** Retain the HTTP status when a response reached the browser. */
    status?: number;
  };

/** Use checked data only when the operation succeeded. */
export type ApiResult<T> = {
  /** Indicate that the response passed the operation’s checks. */
  kind: typeof ProviderResult.Ok;
  /** Supply the checked reply to the calling store. */
  value: T;
} | ProviderFailure;

/** Keep the revision and operation available for a status check. */
export type ProviderReceipt = z.infer<typeof providerChangeReceiptSchema>;

/** Read the model identifier and retirement flag from a checked registry entry. */
export type RegistryModel = z.infer<typeof providerRegistrySchema>['models'][number];

/** Include only active models while retaining the current prices and task routing. */
export interface Registry
{
  /** List the ids of models that have not been retired. */
  models: string[];
  /** Identify the model selected for each task. */
  taskRouting: TaskRouting;
  /** Tie consent for a priced check to the prices the admin reviewed. */
  priceTableId: string;
}
