import type { z } from 'zod';
import type { ProviderChoiceRefusal, providerChangeReceiptSchema, providerRegistrySchema } from '@opencrane/protocol';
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
  NotFound: 'not_found',
  /** Keep the original command until its outcome can be checked. */
  Failed: 'failed',
} as const;

/** Let the caller decide which failures can safely be retried. */
export type ProviderFailure =
  | { kind: typeof ProviderResult.Access | typeof ProviderResult.Unpriced }
  | { kind: typeof ProviderResult.Forbidden; reason?: ProviderChoiceRefusal }
  | {
    kind: typeof ProviderResult.Invalid | typeof ProviderResult.Conflict
      | typeof ProviderResult.NotFound;
  }
  | { kind: typeof ProviderResult.Failed; status?: number };

/** Use checked data only when the operation succeeded. */
export type ApiResult<T> = { kind: typeof ProviderResult.Ok; value: T } | ProviderFailure;

/** Keep the revision and operation available for a status check. */
export type ProviderReceipt = z.infer<typeof providerChangeReceiptSchema>;

/** Read the model identifier and retirement flag from a checked registry entry. */
export type RegistryModel = z.infer<typeof providerRegistrySchema>['models'][number];

/** Include only active models while retaining the current prices and task routing. */
export interface Registry
{
  models: string[];
  taskRouting: TaskRouting;
  priceTableId: string;
}
