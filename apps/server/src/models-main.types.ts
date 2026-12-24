/** @file Describe the installed services supplied by the current budget leader to Approver. */

import type { Binding } from '@opencrane/authz';
import type {
  DecisionListener, DecisionServiceIdentity, DispatchOptions,
  ProviderVerificationOptions,
} from '@opencrane/models';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { EgressRelayRegistry } from '@opencrane/models/egress-relay';
import type { Db } from '@opencrane/projections/db';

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

/** Keep the writer tied to the connection whose lease permits it to serve requests. */
export interface BudgetLease
{
  /** Check this exact connection before accepting further private work. */
  locked: Db;
  /** Use the writer whose replay completed under this lease. */
  actor: BudgetActor;
}

/** Ask Budget to keep leadership until the installed services have finished shutting down. */
export type RunBudget = (
  database: Db,
  store: BudgetActor['store'],
  silo: string,
  serve: (locked: Db, actor: BudgetActor) => Promise<void>,
) => Promise<void>;
