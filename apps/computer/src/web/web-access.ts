/** @file Connect the Web command to an authorised assistant turn. */

import type { ProxyGrant } from '../gateway/tools/proxy.types.ts';
import { fetchThroughGateway } from './web-fetch.ts';
import type { WebRequest } from './exchange/exchange.types.ts';
import { webRequests } from './exchange/web-requests.ts';

const maximumFetchMs = 30_000;

/** Watch the request directory while the computer accepts Web work. */
export function webAccess(directory: string, gateway: string, turns: Map<string, ProxyGrant>,
  permits: (turnId: string) => boolean)
{
  const pending = new Map<AbortController, string>();
  /** Find a live permission for the requesting conversation. */
  function liveGrant(conversation: string)
  {
    for (const [thread, grant] of turns) {
      if (grant.conversation === conversation && grant.expires > Date.now()
        && permits(grant.turnId)) {
        return { thread, grant };
      }
    }
    throw new Error('Web access requires a live assistant turn.');
  }
  /** Fetch a page with the selected grant and cancellation signal. */
  async function execute(input: WebRequest)
  {
    const { thread, grant } = liveGrant(input.conversation);
    const controller = new AbortController();
    pending.set(controller, grant.turnId);
    const lifetime = Math.min(maximumFetchMs, grant.expires - Date.now());
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(lifetime)]);
    try {
      const request = { url: input.url, gateway, thread, grant, signal };
      return await fetchThroughGateway(request);
    } finally {
      pending.delete(controller);
    }
  }
  const files = webRequests(directory, execute);
  /** Cancel the in-flight Web requests of a stopped turn. */
  function drop(turnId: string)
  {
    for (const [controller, activeTurn] of pending) {
      if (activeTurn === turnId) {
        controller.abort();
      }
    }
  }
  /** Stop watching the exchange and end outstanding work. */
  function close()
  {
    files.close();
    for (const controller of pending.keys()) {
      controller.abort();
    }
  }
  return { drop, close };
}
