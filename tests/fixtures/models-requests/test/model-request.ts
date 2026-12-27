import { writeFile } from 'node:fs/promises';
import { IncomingMessage, ServerResponse, type RequestListener } from 'node:http';
import { Socket } from 'node:net';
import { sendProviderTest } from '@opencrane/agents-verification/agent';
import { computerCredentials } from '@opencrane/auth-computers/credentials';
import { tokenIssuer } from '@opencrane/auth-tokens';
import { exportPKCS8, generateKeyPair } from 'jose';
import { vi } from 'vitest';
import { BudgetActor } from '@opencrane/budgets-actor';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';
import type { ChatGptPlanConfirmation } from '@opencrane/models-chatgpt-plan';
import { decisionHandler } from '@opencrane/models/decision';
import type { DecisionConversationRead } from '@opencrane/models-decisions-conversation';
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';
import { managedKeyReference, modelAdmissionFixture, type AdmissionScenario } from '@opencrane/models/testing/admission';

/** Give the development provider only the serialised body and collect its events without a socket. */
export async function developmentReply(request: Request) {
  const { respondToModel } = await import('../../../../infra/dev-stack/model-stub.ts');
  const response = new ServerResponse(new IncomingMessage(new Socket()));
  const frames: string[] = [];
  /** Keep each write in order so the personal reply reader sees the provider's complete stream. */
  function write(frame: unknown) {
    if (typeof frame !== 'string') throw new Error('Expected a text event');
    frames.push(frame);
    return true;
  }
  vi.spyOn(response, 'write').mockImplementation(write);
  const body = Buffer.from(await request.arrayBuffer());
  await respondToModel(response, [body]);
  const contentType = response.getHeader('content-type');
  if (typeof contentType !== 'string') throw new Error('Missing provider content type');
  const headers = { 'content-type': contentType };
  return new Response(frames.join(''), { status: response.statusCode, headers });
}

/** Read the frames a chat client receives, including the final assistant message. */
export function readModelEvents(body: string) {
  const events: unknown[] = [];
  const frames = body.split('\n\n');
  for (const frame of frames) {
    if (!frame) continue;
    const lines = frame.split('\n');
    const data = lines.find(isData);
    if (!data) throw new Error('Missing event data');
    events.push(JSON.parse(data.slice(6)));
  }
  return events;
}

/** Ignore the event name when decoding a single-line data field. */
function isData(line: string) {
  return line.startsWith('data: ');
}

export interface SignedRequestScenario extends Pick<AdmissionScenario, 'afterDispatch'> {
  managed?: { organisationKey: string | undefined };
}

/** Only requests without a queued message need a separate confirmation. */
interface ChatGptStandIn {
  grants: ChatGptGrants;
  confirmation: ChatGptPlanConfirmation;
}

/** Use an ephemeral signing key for the server and the decision handler. */
export async function modelIssuer(directory: string) {
  const issuer = 'https://lifecycle.example.test/';
  const privateKeyPath = directory + '/issuer.pem';
  const keys = await generateKeyPair('ES256', { extractable: true });
  await writeFile(privateKeyPath, await exportPKCS8(keys.privateKey), { mode: 0o600 });
  const tokens = await tokenIssuer({ privateKeyPath, issuer });
  return { issuer, tokens };
}

/** Keep simulated organisation credentials separate from the member's grant. */
export async function managedProvider(directory: string, managed: SignedRequestScenario['managed']) {
  if (!managed) return undefined;
  const secrets = providerSecrets(directory + '/organisation');
  if (managed.organisationKey !== undefined) {
    await secrets.save(managedKeyReference, managed.organisationKey);
  }
  return { secrets, sendProviderTest, gatewayUrl: 'http://unused.test' };
}

/** Issue passes for the recorded computer and turn, using only this test's signing key. */
export async function signedModelRequest(directory: string, raw: string,
  setup: SignedRequestScenario = {}) {
  const { managed, ...changes } = setup;
  const scenario = { privateChat: true, managed: managed !== undefined, ...changes };
  const fixture = await modelAdmissionFixture(raw, scenario);
  const { actor, binding, request } = fixture;
  await actor.start();
  const { issuer, tokens } = await modelIssuer(directory);
  const credentials = computerCredentials(actor.store, tokens, actor.silo);
  const { computer, turnToken } = fixture.identity;
  const computerId = computer.computer;
  const assistantId = computer.assistant;
  const pass = await tokens.computer({ silo: actor.silo, assistantId, computerId,
    generation: computer.generation, tokenId: 'token:' + computerId });
  const turn = await credentials.turn({ assistantId, conversationId: turnToken.conversation,
    turnId: turnToken.turn, requesterId: turnToken.requester, threadId: turnToken.thread,
    task: turnToken.task, model: turnToken.model, providerId: turnToken.providerId,
    bindingSequence: turnToken.bindingSequence });

  /** Supply the saved conversation as the projection would for this one active turn. */
  function conversationHistory(read: DecisionConversationRead) {
    if (read.conversationId !== turnToken.conversation || read.turnId !== turnToken.turn) {
      throw new Error('Unexpected chat');
    }
    const { conversation } = request;
    const sequence = conversation.at(-1)!.sequence;
    return Promise.resolve({ conversation, sequence });
  }
  const identity = { issuer, jwks: tokens.jwks, conversationHistory };
  const providers = await managedProvider(directory, managed);
  const options = { providers, logger: { warn: vi.fn() } };
  /** Take confirmation only from the service, independently of the computer's headers and body. */
  function post(current: BudgetActor, standIn?: ChatGptStandIn, url = '/v1/responses',
    session = turnToken.thread, body = raw) {
    const headers = { authorization: 'Bearer ' + pass.value, 'x-turn-token': turn.value,
      'session-id': session, 'content-type': 'application/json' };
    const service = standIn ? { ...identity, chatGptGrants: standIn.grants } : identity;
    const handle = decisionHandler(current, service, binding, options, standIn?.confirmation);
    return send(handle, url, headers, body);
  }
  /** Replay the budget log before checking a new decision for the same signed turn. */
  async function restart() {
    const recovered = new BudgetActor(actor.store, actor.silo, actor.now);
    await recovered.start();
    return { actor: recovered, post: post.bind(undefined, recovered) };
  }
  return { actor, post: post.bind(undefined, actor), restart, warnings: options.logger.warn.mock.calls };
}

/** Both ordinary Node listeners and commands that finish asynchronously run in these fixtures. */
type Handler = (...request: Parameters<RequestListener>) => void | Promise<void>;

/** Capture a complete reply and propagate any command failure directly to the calling test. */
export async function send(
  handle: Handler, url: string, headers: Record<string, string>, raw: string,
)
{
  const request = new IncomingMessage(new Socket());
  request.method = 'POST';
  request.url = url;
  request.headers = headers;
  request.complete = true;
  request.push(Buffer.from(raw));
  request.push(null);
  const response = new ServerResponse(request);
  const finished = Promise.withResolvers<string>();
  /** Capture the complete response body in place of writing to a socket. */
  function finish(body?: unknown) {
    finished.resolve(typeof body === 'string' ? body : '');
    return response;
  }
  vi.spyOn(response, 'end').mockImplementation(finish);
  await handle(request, response);
  const body = await finished.promise;
  return { status: response.statusCode, headers: response.getHeaders(), body };
}
