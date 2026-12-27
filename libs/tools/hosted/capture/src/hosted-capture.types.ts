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
