/** @file Identify the gateway process allowed to install and confirm one silo's routes. */
import type { ChildProcess } from 'node:child_process';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { GatewayEndpoints, McpRoute } from '@opencrane/models-gateway-runtime/types';
import type { Db } from '@opencrane/projections/db';

/** Decide whether this worker may change the running gateway. */
export const GatewayDeliveryMode = {
  /** Install the approved routes and check which revision the process loaded. */
  Live: 'live',
  /** Rebuild state without replacing files or acknowledging a running gateway. */
  Replay: 'replay',
} as const;

/** Preserve access to built-in Memory when a tool catalogue replaces the active routes. */
export type GatewayRenderSettings = GatewayEndpoints & {
  /** Keep the installation's private Memory connection alongside the reviewed tools. */
  memoryRoute?: McpRoute;
};

/** Bind route installation to the assigned child and the silo that owns its configuration. */
export interface GatewayDeliveryOptions
{
  /** Read the latest request and save the running process's receipts. */
  store: Pick<EventStore, 'append' | 'head' | 'readEvent' | 'readStream'>;
  /** Hold the same PostgreSQL lock as the worker preparing a new revision. */
  db: Db;
  /** Restrict the saved requests and acknowledgements to this silo. */
  silo: string;
  /** Withdraw confirmation as soon as this process exits. */
  child: ChildProcess;
  /** Replace this gateway file atomically after checking leadership. */
  configFile: string;
  /** Verify the loaded revision on this loopback port. */
  controlPort: number;
  /** Retain the deployment's model and Memory routes when replacing the tool list. */
  settings: GatewayRenderSettings;
  /** Prevent a replay from touching a live file or recording a fresh acknowledgement. */
  mode: typeof GatewayDeliveryMode[keyof typeof GatewayDeliveryMode];
  /** Reject a write when the caller has lost the lease. */
  requireLeader?: () => Promise<void>;
}
