/** @file Describe the gateway routes and process settings supplied by the budget leader. */
import type { ChildProcess } from 'node:child_process';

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

/** Give the launcher the same approved routes and settings as the running silo. */
export type GatewaySettings = GatewayModelRoute & {
  /** Verify this executable against the expected digest before starting it. */
  binary: string;
  /** Write the reviewed routes to this private configuration file. */
  configFile: string;
  /** Save only validated usage records for later settlement. */
  usageFile: string;
  /** Accept requests from agent computers on this port. */
  port: number;
  /** Check readiness on a separate local port. */
  readinessPort: number;
  /** Ask the private permission service to authorise the request. */
  decisionUrl: string;
  /** Accept computer credentials only from this issuer. */
  issuer: string;
  /** Override the model endpoint for a local provider. */
  upstream?: string;
  /** Install routes for the tool connections this silo has reviewed. */
  mcpRoutes?: McpRoute[];
  /** Send requests for outside sites to the permission service when configured. */
  egressDecisionUrl?: string;
  /** Register the child for configuration updates before waiting for readiness. */
  onChildSpawn?: (child: ChildProcess, stop: (signal?: NodeJS.Signals) => Promise<void>) => void;
};
