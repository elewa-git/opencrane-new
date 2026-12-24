import type { ProxyGrant } from '../gateway/mcp-proxy.ts';
import { fetchThroughGateway } from './web-fetch.ts';
import { webRequests, type WebRequest } from './web-requests.ts';

export function webAccess(directory: string, gateway: string, turns: Map<string, ProxyGrant>,
  permits: (turnId: string) => boolean) {
  const pending = new Map<AbortController, string>();
  function liveGrant(conversation: string) {
    for (const [thread, grant] of turns) {
      if (grant.conversation === conversation && grant.expires > Date.now()
        && permits(grant.turnId)) {
        return { thread, grant };
      }
    }
    throw new Error('Web access requires a live assistant turn.');
  }
  async function execute(input: WebRequest) {
    const { thread, grant } = liveGrant(input.conversation);
    const controller = new AbortController();
    pending.set(controller, grant.turnId);
    const lifetime = Math.min(30_000, grant.expires - Date.now());
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(lifetime)]);
    try {
      const request = { url: input.url, gateway, thread, grant, signal };
      return await fetchThroughGateway(request);
    } finally {
      pending.delete(controller);
    }
  }
  const files = webRequests(directory, execute);
  function drop(turnId: string) {
    for (const [controller, activeTurn] of pending) {
      if (activeTurn === turnId) {
        controller.abort();
      }
    }
  }
  function close() {
    files.close();
    for (const controller of pending.keys()) {
      controller.abort();
    }
  }
  return { drop, close };
}
