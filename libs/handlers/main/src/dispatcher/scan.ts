import type { EventStore } from '@opencrane/event-store';

export type Scan = (store: EventStore, silo: string, serverId: string, attemptId: number,
  prepareImage: (attempt: unknown, signal?: AbortSignal) => Promise<unknown>,
  readSettings: () => Promise<unknown>,
  readIndependentChecks: (attempt: unknown, signal?: AbortSignal) => Promise<unknown>,
  signal?: AbortSignal) => Promise<{ status: string }>;
