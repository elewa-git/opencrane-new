/** @file Describe the operations available on the gateway's signed command port. */
import type { Binding } from '@opencrane/authz/client';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { ChildStartHandler } from '@opencrane/models/decision-operations.types';
import type { DecisionServiceIdentity } from '@opencrane/models/decision-types';
import type { ProviderVerificationOptions } from '@opencrane/models/provider-routes.types';

/** Supply the same silo and current lease owner to every command on this socket. */
export interface CommandSettings
{
  /** Give only the current writer permission to change a budget. */
  actor: BudgetActor;
  /** Check capabilities against the installation's trusted issuer. */
  identity: DecisionServiceIdentity;
  /** Check current membership and policy for the install. */
  binding: Binding;
  /** Leave verification unavailable when the operator has no provider store. */
  providers: ProviderVerificationOptions | undefined;
  /** Start a recorded child turn only on behalf of its current parent computer. */
  childStart: ChildStartHandler | undefined;
}
