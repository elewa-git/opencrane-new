/** @file Keep the spending change receiver tied to one silo and active writer lease. */

import type { Binding } from '@opencrane/authz/client';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { DecisionIssuer } from '@opencrane/models/decision-operations.types';
import type { Db } from '@opencrane/projections/db';

/** Supply these dependencies from inside the existing runBudget callback. */
export interface BudgetCommandSettings
{
  /** Reuse the writer that replayed this silo while holding its database lock. */
  actor: BudgetActor;
  /** Check the original signed member against the current silo's permissions. */
  binding: Binding;
  /** Accept only the issuer's public verification keys. */
  identity: DecisionIssuer;
  /** Confirm that the same database session still holds the lease. */
  locked: Db;
}
