/** @file Describe the gateway routes and process settings supplied by the budget leader. */
import type {
  ChildProcess, ChildProcessByStdio, SpawnOptionsWithStdioTuple,
} from 'node:child_process';
import type { Readable } from 'node:stream';

import type { GatewayUsageReport } from '@opencrane/events-effects/types';

import type { BudgetActor } from '../budgets/actor.ts';
import type { ToolEventLog } from '../mcp-dispatch.types.ts';

/** Record usage or uncertainty without exposing admission, spending limits or settlement. */
export interface GatewayUsageWriter extends ToolEventLog
{
  /** Save a reported result against its original permit. */
  effect: BudgetActor['effect'];
  /** Keep a hold open when the provider may have run without reporting a charge. */
  uncertain: BudgetActor['uncertain'];
}

/** Keep ordinary Gateway evidence local when the writer receives provider reports privately. */
export interface GatewayUsageReporter extends ToolEventLog
{
  /** Resolve only after the writer acknowledges the permit on this line. */
  reportUsage(report: GatewayUsageReport): Promise<void>;
}

/** Choose one destination for provider reports before reading the first line. */
export type GatewayUsageDestination = GatewayUsageWriter | GatewayUsageReporter;

/** Resume settlement after the last complete usage record. */
export interface UsageCursor
{
  /** Count the bytes already read from the gateway usage file. */
  offset: number;
}

/** Direct an approved tool request to one installed connection. */
export interface McpRoute
{
  /** Identify the server in the reviewed tool catalogue. */
  serverId: string;
  /** Name the reviewed connection to this server. */
  connectionId: string;
  /** Use the address selected when publishing the connection. */
  upstream: string;
}

/** Require a key file unless Models manages the provider call. */
export type GatewayModelRoute =
  | {
      /** Have Models supply provider credentials for each request. */
      managedCalls: true;
      /** Ignore any supplied key file when Models manages the request. */
      keyFile?: string;
    }
  | {
      /** Use the configured provider key when call management is off. */
      managedCalls?: false;
      /** Read the key from this private file when starting the gateway. */
      keyFile: string;
    };

/** Keep startup and replacement routes on the same model and permission endpoints. */
export type GatewayEndpoints = GatewayModelRoute & {
  /** Accept requests from agent computers on this port. */
  port: number;
  /** Check readiness on a separate local port. */
  readinessPort: number;
  /** Ask the private permission service to authorise the request. */
  decisionUrl: string;
  /** Supply the separate gateway receiver whenever a tool route is installed. */
  dispatchUrl?: string;
  /** Accept computer credentials only from this issuer. */
  issuer: string;
  /** Override the model endpoint for a local provider. */
  upstream?: string;
  /** Send requests for outside sites to the permission service when configured. */
  egressDecisionUrl?: string;
};

/** Add the tool connections available before the first catalogue publication. */
export type GatewayRoutes = GatewayEndpoints & {
  /** Install routes for the tool connections this silo has reviewed. */
  mcpRoutes?: McpRoute[];
};

/** Give the launcher the same approved routes and settings as the running silo. */
export type GatewaySettings = GatewayRoutes & {
  /** Verify this executable against the expected digest before starting it. */
  binary: string;
  /** Write the reviewed routes to this private configuration file. */
  configFile: string;
  /** Save only validated usage records for later settlement. */
  usageFile: string;
  /** Register the child for configuration updates before waiting for readiness. */
  onChildSpawn?: (child: ChildProcess, stop: (signal?: NodeJS.Signals) => Promise<void>) => void;
};

/** Start only the verified executable with a private configuration and a restricted environment. */
export interface GatewayCommand
{
  /** Use the exact binary whose digest matched the reviewed build. */
  binary: string;
  /** Pass the path to the generated configuration without a shell. */
  arguments: string[];
  /** Keep both output streams available for usage and startup diagnostics. */
  options: SpawnOptionsWithStdioTuple<'ignore', 'pipe', 'pipe'>;
}

/** Observe both output streams without giving the gateway interactive input. */
export type GatewayChild = ChildProcessByStdio<null, Readable, Readable>;

/** Keep the leader responsible for stopping the gateway before releasing its lease. */
export interface RunningGateway
{
  /** Stop the child and drain pending usage records before returning. */
  stop(signal?: NodeJS.Signals): Promise<void>;
  /** Require both a live child and a working usage log. */
  healthy(): boolean;
}

/** Let the installation supply its launcher without coupling Server to another app. */
export type StartGateway = (settings: GatewaySettings) => Promise<RunningGateway>;
