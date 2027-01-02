/** @file Require a fresh matching Approver reply before each remote catalogue request. */
import { randomUUID } from 'node:crypto';

import type { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import {
  catalogueDecisionWindowMs, catalogueReference, catalogueReply,
} from '@opencrane/tools-catalogue-approval/reference';
import type {
  CatalogueJob, CatalogueReference, CatalogueReply, CheckCataloguePage,
} from '@opencrane/tools-catalogue-approval/reference.types';

const requestFields = catalogueReference.keyof();
const unavailable = 'Catalogue permission unavailable';

/** Compare every reference field against the original, including the nonce for this page. */
function permitsRequest(request: CatalogueReference, reply: CatalogueReply)
{
  const parsed = catalogueReply.safeParse(reply);
  if (!parsed.success || !parsed.data.approved)
    return false;

  for (const key of requestFields.options)
  {
    if (request[key] !== parsed.data[key])
      return false;
  }
  return true;
}

/**
 * Keep the job bound to its original registration and policy, but use a new ID
 * on every page. Cancel a pending decision when the caller loses the lease.
 * A missing, late or changed reply stops the job before DNS lookup.
 */
export async function requireCataloguePage(
  approve: CheckCataloguePage,
  job: CatalogueJob,
  method: InventoryMethod,
  lease: AbortSignal,
): Promise<void>
{
  lease.throwIfAborted();
  const request = catalogueReference.parse({ ...job, method, requestId: randomUUID() });
  const deadline = performance.now() + catalogueDecisionWindowMs;
  const timeout = new AbortController();
  const signal = AbortSignal.any([lease, timeout.signal]);
  const cancelled = Promise.withResolvers<undefined>();

  /** Wake the waiting Gateway even if the permission service never answers. */
  function cancel()
  {
    cancelled.resolve(undefined);
  }

  /** Stop waiting for this page without cancelling other work on the same lease. */
  function expire()
  {
    timeout.abort();
  }

  signal.addEventListener('abort', cancel);
  const timer = setTimeout(expire, catalogueDecisionWindowMs);
  try
  {
    const copy = { ...request };
    const checking = approve(copy, signal);
    const reply = await Promise.race([checking, cancelled.promise]);
    signal.throwIfAborted();
    if (!reply || performance.now() >= deadline || !permitsRequest(request, reply))
      throw new Error(unavailable);
  }
  finally
  {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
