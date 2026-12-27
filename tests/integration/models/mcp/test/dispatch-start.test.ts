/** @file Check that only the first attempt with a permit can start a tool call. */
import { request } from 'node:http';

import { assert, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import { history } from '@opencrane/event-store/event-history';
import { createLogger } from '@opencrane/observability';
import { memoryPreparation } from '@opencrane/tools-dispatch/memory';

import { decisionHandler } from '@opencrane/models-decisions-handler';
import { mcpDispatch, toolDispatchServices } from '@opencrane/tools-mcp-sender';
import { toolReceiver } from '@opencrane/tools-mcp-dispatch/request';

import { body, catalogue, permit, publishedFixture, send }
  from '@opencrane/models-mcp-fixture/dispatch';
import { send as submit } from '@opencrane/models-requests-fixture/request';
import { remoteFixture } from '@opencrane/models-mcp-fixture/remote';
import { listen } from '@opencrane/models-requests-fixture/decision';

/** Match the recorded event name independently of the writer. */
const dispatchStarted = 'tool.dispatch_started';

/** Choose how the second attempt reaches the dispatcher. */
const StartAttempt = {
  /** Return the event store's original duplicate receipt. */
  Duplicate: 'duplicate',
  /** Drop private receipt details when copying the result. */
  Serialised: 'serialised',
  /** Fail before the competing call can publish. */
  Unpublished: 'unpublished',
} as const;

/** Assert the receipt values that distinguish a new start from a replay. */
const AppendExample = {
  /** Confirm the first write. */
  Saved: 'appended',
  /** Report an interrupted attempt. */
  Unavailable: 'unavailable',
  /** Explain that the caller lost its connection. */
  TransportFailure: 'transport_failure',
  /** Return the earlier record without permission to send. */
  Duplicate: 'duplicate_saved',
} as const;

const dispatchStart = z.object({
  type: z.literal(dispatchStarted),
  subject: z.string(),
});

const routes = [
  [false, StartAttempt.Duplicate], [true, StartAttempt.Duplicate],
  [false, StartAttempt.Serialised], [true, StartAttempt.Serialised],
  [false, StartAttempt.Unpublished],
] as const;
type Reply = typeof routes[number][1];

/** Simulate a second caller reaching a start that the first one has already saved. */
async function duplicateStart(remote: boolean, reply: Reply)
{
  const context = await publishedFixture('allow', remote);
  const { setup } = context;
  const destination = remote ? await remoteFixture() : undefined;
  if (destination)
  {
    onTestFinished(destination.close);
    destination.revision(catalogue.schemaDigest);
    setup.dispatchOptions.routes.length = 0;
    setup.dispatchOptions.remoteNetwork = destination.network;
  }
  const headers = { ...context.headers, ...context.constants };
  const token = await permit(setup, headers);
  const store = setup.nats.store;
  const append = store.append.bind(store);
  const starts: AppendResult[] = [];
  let subject = '';
  /** Let the store resolve the second append before returning its reply to Gateway. */
  async function saveTwice(command: AppendCommand): Promise<AppendResult>
  {
    const event = dispatchStart.safeParse(command.event);
    if (!event.success)
      return append(command);
    subject = event.data.subject;
    const first = await append(command);
    starts.push(first);
    let attempt = command;
    if (reply === StartAttempt.Unpublished)
    {
      const cause = new Error('The competing request failed before publication');
      attempt = { ...command, signal: AbortSignal.abort(cause) };
    }
    const second = await append(attempt);
    starts.push(second);
    if (reply === StartAttempt.Serialised)
      return { ...second };
    return second;
  }
  const writer = vi.spyOn(store, 'append');
  writer.mockImplementation(saveTwice);
  try
  {
    const response = await send(setup, token);
    const replay = await send(setup, token);
    assert.lengthOf(starts, 2);
    assert.strictEqual(starts[0]?.outcome?.kind, AppendExample.Saved);
    if (reply === StartAttempt.Unpublished)
    {
      assert.strictEqual(starts[1]?.status, AppendExample.Unavailable);
      const failure = { kind: AppendExample.TransportFailure, possiblyPublished: false };
      assert.deepEqual(starts[1]?.outcome, failure);
    }
    else
    {
      assert.strictEqual(starts[1]?.status, AppendExample.Saved);
      assert.strictEqual(starts[1]?.outcome?.kind, AppendExample.Duplicate);
    }
    assert.strictEqual(response.status, 403);
    assert.strictEqual(replay.status, 403);
    const received = setup.received();
    assert.strictEqual(received, 0);
    if (destination)
      assert.lengthOf(destination.received, 0);
    const rows = await history(store, subject, 'test');
    assert.lengthOf(rows, 2);
    assert.strictEqual(rows[1]?.event.type, dispatchStarted);
  }
  finally
  {
    writer.mockRestore();
  }
}

it.each(routes)('cannot send or close another start, remote=%s, reply=%s', duplicateStart);

/** Require the same private refusal for the first bad request and any later replay. */
async function checkRefusal(response: Response)
{
  assert.strictEqual(response.status, 403);
  const marker = response.headers.get('x-opencrane-decision');
  assert.strictEqual(marker, 'refused');
  const reply = await response.text();
  assert.strictEqual(reply, '{}');
}

const toolPath = '/dispatch/mcp/fixture/installed';
const incompleteJson = '{"unfinished":';
type Setup = Awaited<ReturnType<typeof publishedFixture>>['setup'];

/** Check the only operation available to the receiver before it reads the body. */
async function consumesBeforeParsing()
{
  const token = 'single-use-example';
  const calls: string[] = [];

  /** Stand in for an issuer that has no permit for these bytes. */
  function take(value: string)
  {
    calls.push(value);
    return undefined;
  }

  /** A malformed upload must stop before a tool can receive it. */
  function unexpectedDelivery(): Promise<void>
  {
    calls.push('delivered');
    const failure = new Error('Malformed upload reached the delivery step');
    return Promise.reject(failure);
  }

  const receive = toolReceiver(unexpectedDelivery, take);
  const headers = { 'x-opencrane-mcp-permit': token };
  const response = await submit(receive, toolPath, headers, incompleteJson);
  assert.strictEqual(response.status, 403);
  assert.deepEqual(calls, [token]);
}

it('asks the issuer to spend a permit even when the upload cannot parse', consumesBeforeParsing);

/** Give the original request helper a second private address without changing a live fixture. */
function atReceiver(setup: Setup, dispatchUrl: string, decisionUrl = setup.options.decisionUrl)
{
  const options = { ...setup.options, decisionUrl, dispatchUrl };
  return { ...setup, options };
}

/** Bind two private sockets to one issuer without exposing its permits to either test client. */
async function sharedIssuer()
{
  const { setup, headers, constants } = await publishedFixture();
  const { actor, identity, binding, dispatchOptions } = setup;
  const services = toolDispatchServices(actor);
  const gateway = mcpDispatch(services, dispatchOptions);
  const preparationRoute = memoryPreparation(dispatchOptions.routes);
  const permits = { ...gateway.permits, preparationRoute };
  const logger = createLogger('gateway-decision');
  const settings = { dispatchOptions, permits, logger };
  const handler = decisionHandler(actor, identity, binding, settings);
  const approver = await listen(handler);
  onTestFinished(approver.close);
  const first = await listen(gateway.receive);
  onTestFinished(first.close);
  const second = await listen(gateway.receive);
  onTestFinished(second.close);
  const original = atReceiver(setup, first.url, approver.url);
  const sibling = atReceiver(setup, second.url, approver.url);
  const approved = { ...headers, ...constants };
  return { original, sibling, approved };
}

/** Only one complete upload may win, even when the issuer serves two listening sockets. */
async function racesReceivers()
{
  const { original, sibling, approved } = await sharedIssuer();
  const token = await permit(original, approved);
  const first = send(original, token);
  const second = send(sibling, token);
  const [left, right] = await Promise.all([first, second]);
  const success = left.status === 200 ? left : right;
  const refused = left.status === 200 ? right : left;
  assert.strictEqual(success.status, 200);
  await success.text();
  await checkRefusal(refused);
  assert.strictEqual(original.received(), 1);
}

it('allows only one receiver to use the same permit', racesReceivers);

/** A fresh issuer cannot reload a permit from the same actor, publication or saved history. */
async function refusesOldPermits()
{
  const { setup, headers, constants } = await publishedFixture();
  const approved = { ...headers, ...constants };
  const spent = await permit(setup, approved);
  const sent = await send(setup, spent);
  assert.strictEqual(sent.status, 200);
  await sent.text();
  const unused = await permit(setup, approved);
  const services = toolDispatchServices(setup.actor);
  const replacement = mcpDispatch(services, setup.dispatchOptions);
  const socket = await listen(replacement.receive);
  onTestFinished(socket.close);
  const restarted = atReceiver(setup, socket.url);
  const spentAgain = await send(restarted, spent);
  await checkRefusal(spentAgain);
  const old = await send(restarted, unused);
  await checkRefusal(old);
  assert.strictEqual(setup.received(), 1);
  // Prove expiry did not cause the refusal by presenting the unused permit to its live issuer.
  const accepted = await send(setup, unused);
  assert.strictEqual(accepted.status, 200);
  await accepted.text();
  assert.strictEqual(setup.received(), 2);
}

it('cannot restore spent or unused permits under a replacement issuer', refusesOldPermits);

/** A rejected upload cannot leave a working permit for the approved body. */
async function refusesReplay(upload: string)
{
  const { original, sibling, approved } = await sharedIssuer();
  const token = await permit(original, approved);
  const invalid = await send(original, token, upload);
  const otherSocket = await send(sibling, token);
  const replay = await send(original, token);
  await checkRefusal(invalid);
  await checkRefusal(otherSocket);
  await checkRefusal(replay);
  const sent = original.received();
  assert.strictEqual(sent, 0);
}

/** Fail parsing before a body digest can be compared with the approved request. */
async function malformedUpload()
{
  await refusesReplay(incompleteJson);
}

/** Send a valid JSON value one byte over the private request limit. */
async function oversizedUpload()
{
  const maximumBytes = 1_048_576;
  const padding = ' '.repeat(maximumBytes + 1 - Buffer.byteLength(body));
  await refusesReplay(body + padding);
}

/** The listener must reserve the first request even while its body is still in transit. */
async function refusesConcurrentUpload()
{
  const { original, sibling, approved } = await sharedIssuer();
  const token = await permit(original, approved);
  const url = original.options.dispatchUrl + toolPath;
  const firstHeaders = {
    'x-opencrane-mcp-permit': token,
    'content-length': Buffer.byteLength(body),
    expect: '100-continue',
  };
  const options = { method: 'POST', headers: firstHeaders };
  const first = request(url, options);
  const ready = Promise.withResolvers<void>();
  first.once('continue', ready.resolve);
  first.once('error', ready.reject);
  try
  {
    first.flushHeaders();
    await ready.promise;
    const replay = await send(sibling, token);
    await checkRefusal(replay);
    const sent = original.received();
    assert.strictEqual(sent, 0);
  }
  finally
  {
    first.destroy();
  }
}

/** A leading byte order mark changes the approved bytes even when the JSON is identical. */
async function markedUpload()
{
  const byteOrderMark = '\uFEFF';
  await refusesReplay(byteOrderMark + body);
}

/** An unrelated URL must not let a caller cancel an approved tool request. */
async function unrelatedRoute()
{
  const { setup, headers, constants } = await publishedFixture();
  const approved = { ...headers, ...constants };
  const token = await permit(setup, approved);
  const missing = await send(setup, token, body, '/unrelated');
  assert.strictEqual(missing.status, 404);
  const response = await send(setup, token);
  assert.strictEqual(response.status, 200);
  const sent = setup.received();
  assert.strictEqual(sent, 1);
}

it('spends the permit even when the first upload is malformed JSON', malformedUpload);
it('spends the permit even when the first upload exceeds one MiB', oversizedUpload);
it('spends the permit even when the first upload is incomplete', refusesConcurrentUpload);
it('spends the permit and rejects approved JSON with a leading byte order mark', markedUpload);
it('leaves the permit alone outside the tool receiver', unrelatedRoute);

/** Preserve the permit when a configuration refresh changes only the order of route fields. */
async function reorderedRoute()
{
  const { setup, headers, constants } = await publishedFixture();
  const approved = { ...headers, ...constants };
  const token = await permit(setup, approved);
  const { routes } = setup.dispatchOptions;
  const current = routes[0];
  assert.isDefined(current);
  const { serverId, ...rest } = current;
  routes[0] = { ...rest, serverId };
  const response = await send(setup, token);
  assert.strictEqual(response.status, 200);
  const sent = setup.received();
  assert.strictEqual(sent, 1);
}

/** Even an unchanged server ID cannot authorise a replacement instance. */
async function replacedRoute()
{
  const { setup, headers, constants } = await publishedFixture();
  const approved = { ...headers, ...constants };
  const token = await permit(setup, approved);
  const { routes } = setup.dispatchOptions;
  const current = routes[0];
  assert.isDefined(current);
  routes[0] = { ...current, generation: 'replacement' };
  const response = await send(setup, token);
  await checkRefusal(response);
  const sent = setup.received();
  assert.strictEqual(sent, 0);
}

it('allows a refreshed route with the same fields in another order', reorderedRoute);
it('rejects a refreshed route for another instance', replacedRoute);
