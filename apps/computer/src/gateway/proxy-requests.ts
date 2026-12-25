/** @file Track pending gateway calls so an interrupted turn can stop spending. */

import type { ClientRequest, ServerResponse } from 'node:http';
import { modelRefusals } from './model-refusals.ts';

/** Associate open requests with the turn that owns them. */
export function proxyRequests() {
  const refusals = modelRefusals();
  const active = new Map<string, Set<() => void>>();

  /** Register one request until its response ends. */
  function track(turnId: string, outgoing: ClientRequest, response: ServerResponse) {
    const requests = active.get(turnId) ?? new Set<() => void>();
    active.set(turnId, requests);
    /** Cancel the upstream request when work stops. */
    function abort() {
      outgoing.destroy();
      if (!response.writableEnded) response.destroy();
    }
    /** Release the request when its caller disconnects. */
    function disconnected() {
      outgoing.destroy();
      requests.delete(abort);
      if (!requests.size && active.get(turnId) === requests) active.delete(turnId);
    }
    requests.add(abort);
    // Keep tracking until the client finishes, even if the upstream has already replied.
    response.once('close', disconnected);
  }

  /** Stop outstanding requests for a turn that lost its grant. */
  function drop(turnId: string) {
    const requests = active.get(turnId);
    active.delete(turnId);
    refusals.drop(turnId);
    for (const abort of requests ?? []) abort();
  }

  return { track, drop, forward: refusals.forward, modelRefusal: refusals.reason };
}
