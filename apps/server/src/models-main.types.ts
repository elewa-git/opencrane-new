/** @file Describe the installed services supplied by the current budget leader to Approver. */

import type { Binding } from '@opencrane/authz';
import type {
  BudgetActor, DecisionListener, DecisionServiceIdentity, DispatchOptions,
  ProviderVerificationOptions,
} from '@opencrane/models';
import type { EgressRelayRegistry } from '@opencrane/models/egress-relay';

/** Reuse the leader's writer and the same credentials on all private routes. */
export interface ApproverServices
{
  /** Only the holder of the silo lease may supply its budget writer. */
  actor: BudgetActor;
  /** Check private calls with the installation's credentials and conversation history. */
  identity: DecisionServiceIdentity;
  /** Look up current permissions in this silo. */
  binding: Binding;
  /** Bind the local port assigned to this installation. */
  port: number;
  /** Verify calls to managed providers when a secret store is available. */
  providers: ProviderVerificationOptions | undefined;
  /** Use the same installed tool configuration and leadership checks as the gateway. */
  dispatchOptions: DispatchOptions;
  /** Track the network connections opened for authorised turns. */
  egress: EgressRelayRegistry;
}

/** Wait for the private address before starting the gateway. */
export type StartApprover = (services: ApproverServices) => Promise<DecisionListener>;
