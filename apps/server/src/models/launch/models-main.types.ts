/** @file Describe the installed services supplied by the current budget leader to Approver. */

import type { Binding } from '@opencrane/authz/client';
import type { PrepareNight } from '@opencrane/memory-preparation/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type {
  DecisionListener,
  DecisionServiceIdentity,
  DispatchOptions,
} from '@opencrane/models-decisions-contracts';
import type { ProviderVerificationOptions } from '@opencrane/models-providers-verification/routes.types';
import type { BudgetActor } from '@opencrane/budgets-actor';
import type { EgressRelayRegistry } from '@opencrane/isolation-network-relay';
import type { GatewayUsageReporter, StartGateway } from '@opencrane/models-gateway-runtime/types';
import type { Db, Query } from '@opencrane/projections/db';
import type { PersonalOAuthRefreshOptions } from '@opencrane/tools-accounts/options';

/** Let the leader check freshness without giving it a client for remote tool servers. */
interface CatalogueMonitor
{
  /** Refresh the installation list and report any failure to the process supervising the lease. */
  tick: (onError: (error: Error) => void) => void;
  /** Refuse a tool call when the current registration has no recent matching catalogue. */
  requireCurrent: (serverId: string) => void;
  /** Cancel pending checks before the leader releases its database connection. */
  close: () => void;
}

/** Keep one relay registry for the lifetime of the current budget lease. */
interface GatewayRelays
{
  /** Confirm and register each permitted connection with the private listener. */
  registry: EgressRelayRegistry;
  /** Stop tracking process cancellation before the shutdown sequence drains receipts. */
  stopWatching: () => void;
  /** Stop accepting connections and wait briefly for outstanding access checks and receipts. */
  close: () => Promise<void>;
}

/** Keep one usage file and its read position for the lifetime of the Gateway child. */
interface GatewayUsageFile
{
  /** Tell the child where to append reports for this installation. */
  readonly file: string;
  /** Send complete lines and remember the first unconfirmed byte. */
  poll: () => Promise<void>;
  /** Reject an incomplete report after the child has flushed and closed the file. */
  finish: () => Promise<void>;
}

/** Supply the operations that Agent Gateway owns while the silo has a leader. */
export interface GatewayServices
{
  /** Start the gateway with this installation's private listeners. */
  startGateway: StartGateway;
  /** Bind one usage file to the current writer before the child starts. */
  gatewayUsageReader: (directory: string, reporter: GatewayUsageReporter) => GatewayUsageFile;
  /** Recover the current installation's receipts before accepting permits on private ports. */
  startRelays: (
    store: EventStore,
    silo: string,
    directory: string,
    refused: () => void,
    signal: AbortSignal,
  ) => Promise<GatewayRelays>;
  /** Keep tool approvals tied to the remote descriptions reviewed in this silo. */
  remoteCatalogueWatch: (
    database: Query,
    store: EventStore,
    silo: string,
    requireLeader: () => Promise<void>,
  ) => CatalogueMonitor;
}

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
  /** Give the launcher the installed routes and checks without the credential reader. */
  dispatchOptions: Pick<DispatchOptions,
    'routes' | 'remoteNetwork' | 'acknowledged' | 'requireLeader' | 'requireCatalogue' | 'childStart'>;
  /** Supply only the gateway with the operation that can prepare a recorded night. */
  maintenancePrepare: PrepareNight;
  /** Track the network connections opened for authorised turns. */
  egress: EgressRelayRegistry;
}

/** Keep permission requests and approved tool calls on separate private ports. */
export interface PrivateListeners extends DecisionListener
{
  /** Route the approved body to Agent Gateway for the single-use permit check. */
  dispatchUrl: string;
}

/** Start the gateway only after both of its private addresses are available. */
export type StartListeners = (
  services: ApproverServices, locked: Db,
) => Promise<PrivateListeners>;

/** Configure personal dispatch under one lease and return only the listener startup operation. */
export type PrepareListeners = (
  database: Pick<Db, 'lock'>,
  actor: Pick<PersonalOAuthRefreshOptions, 'store'>,
  binding: Binding,
) => Promise<StartListeners>;

/** Keep the writer tied to the connection whose lease permits it to serve requests. */
export interface BudgetLease
{
  /** Check this exact connection before accepting further private work. */
  locked: Db;
  /** Use the writer whose replay completed under this lease. */
  actor: BudgetActor;
  /** Let Budget check its session between local delivery, the period change and expiry. */
  poll: BudgetPoll;
}

/** Run the local reader under the writer lease before changing periods or expiring holds. */
interface BudgetPoll
{
  /** Check the session before the launcher checks Gateway health. Allow one usage pass. */
  begin: () => Promise<(ingest: () => Promise<void>) => Promise<void>>;
  /** Distinguish a failed lease probe from other reasons to shut down. */
  lostLease: () => boolean;
}

/** Ask Budget to keep leadership until the installed services have finished shutting down. */
export type RunBudget = (
  database: Db,
  store: BudgetActor['store'],
  silo: string,
  serve: (locked: Db, actor: BudgetActor, poll: BudgetPoll) => Promise<void>,
) => Promise<void>;
