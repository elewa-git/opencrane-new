/** @file Check Gateway's fixed catalogue job while its page request remains live. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import { cataloguePermission } from '@opencrane/tools-catalogue-approval/decision';
import type {
  CatalogueReference, CheckCataloguePage,
} from '@opencrane/tools-catalogue-approval/reference.types';

/** Bind the read-only operation to this silo. No tool listener or credentials are needed. */
export function catalogueApproval(store: EventStore, silo: string): CheckCataloguePage
{
  const decide = cataloguePermission(store, silo);

  /** Ignore cancelled requests before reading the stream and before returning the decision. */
  async function approve(request: CatalogueReference, signal: AbortSignal)
  {
    signal.throwIfAborted();
    const reply = await decide(request);
    signal.throwIfAborted();
    return reply;
  }

  return approve;
}
