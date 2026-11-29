import type { Binding } from '@opencrane/authz';
import type { BudgetActor } from './actor.ts';
import { authoriseEgress } from './egress-admission.ts';
import type { EgressRelayRegistry } from './egress-relay.ts';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { computerCredentials, tokenVerifier, type tokenIssuer } from '@opencrane/auth';
import { egressDestinationSchema } from '@opencrane/events';
import { sha256HexOfJson } from '@opencrane/events/digest';
import type { EventStore } from '@opencrane/event-store';
import { createLogger } from '@opencrane/observability';
import type { DecisionServiceIdentity } from './decision.ts';
import { decisionIdentity } from './decision-context.ts';
import { readBody } from './decision-request-body.ts';
import { readEgressDomains } from './egress-domains.ts';

export type EgressSigner = Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'egress'>;
const logger = createLogger('egress-capability');

export async function issueEgressCapability(request: IncomingMessage, response: ServerResponse,
  store: EventStore, silo: string, identity: DecisionServiceIdentity) {
  try {
    if (request.method !== 'POST' || !identity.egress) throw new Error('Egress unavailable');
    const destination = egressDestinationSchema.parse(JSON.parse(await readBody(request)));
    const verifier = tokenVerifier(identity.jwks, identity.issuer);
    const credentials = computerCredentials(store, verifier, silo);
    const checked = await credentials.check(request.headers, undefined, performance.now() + 10_000);
    const { computer, turnToken } = decisionIdentity(checked);
    if (turnToken.task !== 'chat_turn' || turnToken.sharingClass) {
      throw new Error('Web access unavailable for this turn');
    }
    const policy = await readEgressDomains(store, silo, performance.now() + 2000);
    const operationId = randomUUID();
    const operationDigest = sha256HexOfJson([destination.host, destination.port, turnToken.turn]);
    const input = { ...destination, silo, requester: turnToken.requester,
      assistant: computer.assistant, computer: computer.computer, generation: computer.generation,
      conversation: turnToken.conversation, thread: turnToken.thread, turn: turnToken.turn,
      operationId, operationKind: 'web-fetch', operationDigest, channel: 'command' as const,
      siloPosition: policy.sequence, turnExpiresAt: turnToken.exp * 1000,
      grantExpiresAt: Math.min(computer.exp, turnToken.exp) * 1000 };
    // Issue a destination-bound pass only. CONNECT still checks live work, access and spending.
    const pass = await identity.egress.egress(input);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(pass));
  } catch (error) {
    logger.warn({ err: error, operation: 'egress.capability' }, 'Web access pass refused');
    response.writeHead(403);
    response.end('{"reason":"egress_refused"}');
  }
}

export function egressRequests(actor: BudgetActor, identity: DecisionServiceIdentity,
  binding: Binding, registry?: EgressRelayRegistry) {
  function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.url === '/egress/capability') {
      void issueEgressCapability(request, response, actor.store, actor.silo, identity);
      return true;
    }
    if (request.url === '/authorize/egress') {
      void authoriseEgress(request, response, actor, identity, binding, registry);
      return true;
    }
    return false;
  }
  return handle;
}
