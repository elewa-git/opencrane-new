/** @file Describe the approved Pod and the requests an agent can send during catalogue capture. */
import type { z } from 'zod';

import type { mcpHostedRunSchema } from '@opencrane/events-tools-catalogue';
import type { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';

/** Identify the observed image, platform, workload specification, Pod and generation. */
export type HostedRun = z.infer<typeof mcpHostedRunSchema>;

/** Restrict the catalogue agent to one verified workload and two inventory methods. */
export interface HostedCaptureTransport
{
  /** Return the image and Pod currently owned by the worker. */
  observe(signal: AbortSignal): Promise<HostedRun>;
  /** Ask Gateway for the review description or one page of tool definitions. */
  request(method: InventoryMethod, cursor: string | undefined, signal: AbortSignal): Promise<string>;
}

/** Keep both writes and the intervening discovery tied to one run of one installation. */
export interface HostedCapture
{
  /** Identify the customer that owns the registration. */
  readonly silo: string;
  /** Name the registered server in that silo. */
  readonly serverId: string;
  /** Match the Pod and image seen before and after discovery. */
  readonly run: HostedRun;
}
