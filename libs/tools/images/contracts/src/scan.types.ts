/** @file Define how the dispatcher asks the image worker to check a saved attempt. */
import type { EventStore } from '@opencrane/event-store/jetstream';

/** Check the registered tool image and report whether the worker saved a result. */
export type Scan = (store: EventStore, silo: string, serverId: string, attemptId: number,
  prepareImage: (attempt: unknown, signal?: AbortSignal) => Promise<unknown>,
  readSettings: () => Promise<unknown>,
  readIndependentChecks: (attempt: unknown, signal?: AbortSignal) => Promise<unknown>,
  signal?: AbortSignal) => Promise<{ status: string }>;
