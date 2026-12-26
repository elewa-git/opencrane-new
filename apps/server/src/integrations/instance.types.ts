/** @file Describe the options for tool instance routes and the worker’s temporary pass. */
import type { mcpInstanceWorkerRegistration }
  from '@opencrane/tools-catalogue/instances/observation';
import type { ChatOptions } from '../chat/options.ts';

/** Reuse the member checks without passing the chat keys to an instance route. */
export type McpInstanceOptions = Omit<ChatOptions, 'keys'>;

/** Bind each worker to the run and revision checked by Tools. */
export type InstanceWorker = Awaited<ReturnType<typeof mcpInstanceWorkerRegistration>>;

/** Cancel pending work when the pass expires or another worker replaces this one. */
export interface InstanceLease
{
  /** Match reports to the registered worker for this run. */
  worker: InstanceWorker;
  /** Refuse the pass at this time in milliseconds since the Unix epoch. */
  expiresAt: number;
  /** Stop pending checks when the pass expires or the worker changes. */
  controller: AbortController;
  /** Cancel the scheduled expiry when another worker takes over. */
  expiryTimer?: NodeJS.Timeout;
}
