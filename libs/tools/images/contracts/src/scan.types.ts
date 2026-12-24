/** @file Define how the dispatcher asks the image worker to check a saved attempt. */
import type { EventStore } from '@opencrane/event-store/jetstream';

/** Check the registered tool image and report whether the worker saved a result. */
export type Scan = (store: EventStore, silo: string, serverId: string, attemptId: number,
  prepareImage: (attempt: unknown, signal?: AbortSignal) => Promise<unknown>,
  readSettings: () => Promise<unknown>,
  readIndependentChecks: (attempt: unknown, signal?: AbortSignal) => Promise<unknown>,
  signal?: AbortSignal) => Promise<{ status: string }>;

/** Supply trusted files and check settings for one verified attempt. */
export type Inputs = {
  /** Load the exact image the registration or retry identifies. */
  prepareImage: Parameters<Scan>[4];
  /** Supply the scanner configuration for this installation. */
  readSettings: Parameters<Scan>[5];
  /** Verify the publisher, licences and vulnerability evidence for the same image. */
  readIndependentChecks: Parameters<Scan>[6];
};
