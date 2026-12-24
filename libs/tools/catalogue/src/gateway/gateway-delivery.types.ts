/** @file Identify the gateway process allowed to install and confirm one silo's routes. */
import type { ChildProcess } from 'node:child_process';

import type { EventStore } from '@opencrane/event-store';
import type { Db } from '@opencrane/projections';

import type { GatewayDeliveryMode } from './gateway-delivery.ts';
import type { GatewayRenderSettings } from './gateway-renderer.ts';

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
