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
  worker: InstanceWorker;
  expiresAt: number;
  controller: AbortController;
  expiryTimer?: NodeJS.Timeout;
}
