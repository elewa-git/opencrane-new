/** @file Show an admin what is saved about one tool server without calling the server. */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { parameters, loadFacts } from '@opencrane/tools-catalogue-access/integration-facts';

const emptyQuery = z.strictObject({});

/**
 * Reply with the saved facts within ten seconds. Check admin access after loading them, so
 * someone who loses access during the read sees nothing.
 */
export async function readIntegrationFacts(request: FastifyRequest, reply: FastifyReply,
  options: GroupOptions, memberId: string) {
  const { serverId } = parameters.parse(request.params);
  emptyQuery.parse(request.query);
  const deadline = performance.now() + 10_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function expire(_resolve: (value: never) => void, reject: (reason: Error) => void) {
    function unavailable() {
      reject(new Error('Integration facts unavailable'));
    }
    timer = setTimeout(unavailable, 10_000);
  }
  try {
    const limit = new Promise<never>(expire);
    const facts = await Promise.race([loadFacts(options, serverId, deadline), limit]);
    clearTimeout(timer);
    if (performance.now() > deadline) {
      throw new Error('Integration facts unavailable');
    }
    // Load saved evidence first so access lost during the read cannot expose it.
    await readActiveMember(options.store, options.binding, memberId, 'admin');
    if (!facts) {
      return reply.code(404).send({ status: 'not_found' });
    }
    return reply.send(facts);
  } finally {
    clearTimeout(timer);
  }
}
