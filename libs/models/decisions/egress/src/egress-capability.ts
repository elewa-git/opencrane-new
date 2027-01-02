/**
 * @file Issue passes for single websites and route web requests to the right check.
 *
 * A computer asks for a pass first and then opens the connection with it. The pass alone grants
 * nothing, because the connection check still looks at the live turn, access and spending.
 */
import type { Binding } from '@opencrane/authz/client';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { authoriseEgress } from './egress-admission.ts';
import { requireEgressTurn, requireSavedEgressTurn } from './egress-turn.logic.ts';
import type { EgressRelayRegistry } from '@opencrane/isolation-network-relay';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { computerCredentials } from '@opencrane/auth-computers/credentials';
import { tokenVerifier, type tokenIssuer } from '@opencrane/auth-tokens';
import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { egressDestinationSchema } from '@opencrane/events-egress';
import { sessionAssistantSchema } from '@opencrane/events-agents';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { readFirstEvent } from '@opencrane/event-store-reads-positions/first';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { createLogger } from '@opencrane/observability';
import { decisionIdentity } from '@opencrane/models-decisions-model-admission/decision-identity';
import { readBody } from '@opencrane/models-decision-request';
import { readEgressDomains } from '@opencrane/isolation-network-egress/domains';

type EgressSigner = Pick<Awaited<ReturnType<typeof tokenIssuer>>, 'egress'>;
/** Supply the keys that verify a computer and sign its web passes. */
export type EgressServiceIdentity = Parameters<typeof authoriseEgress>[3] & {
  /** Sign passes for one website. Without it, no pass can be issued. */
  egress?: EgressSigner;
};
const logger = createLogger('egress-capability');

/** Bind a web pass to the destination and the checked computer turn. */
async function issueEgressCapability(request: IncomingMessage, response: ServerResponse,
  store: EventStore, silo: string, identity: EgressServiceIdentity) {
  try {
    if (request.method !== 'POST' || !identity.egress) {
      throw new Error('Egress unavailable');
    }
    const destination = egressDestinationSchema.parse(JSON.parse(await readBody(request)));
    const verifier = tokenVerifier(identity.jwks, identity.issuer);
    const credentials = computerCredentials(store, verifier, silo);
    const deadline = performance.now() + 10_000;
    const checked = await credentials.check(request.headers, undefined, deadline);
    const { computer, turnToken } = decisionIdentity(checked);
    requireEgressTurn(turnToken);
    /** Select the first saved start for the turn named by the pass. */
    function takeStart(summary: ComputerSummary) {
      return summary.turns.get(turnToken.turn)?.firstStart;
    }
    const started = await readStreamSummary(store, silo, `computer-${computer.assistant}`,
      computerSummary, deadline, takeStart);
    if (!started) {
      throw new Error('Web access unavailable for this turn');
    }
    const assistantRequest = { silo, subject: `assistant-${computer.assistant}`,
      type: 'assistant.created', deadline };
    const assistant = await readFirstEvent(store, assistantRequest);
    const savedAssistant = sessionAssistantSchema.parse(assistant.event.data);
    requireSavedEgressTurn(started.event, savedAssistant.kind);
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

/** Give the decision server a handler for requests from a computer. */
export function egressRequests(actor: BudgetActor, identity: EgressServiceIdentity,
  binding: Binding, registry?: EgressRelayRegistry) {
  /** Route the request to the check for the requested operation. */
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
