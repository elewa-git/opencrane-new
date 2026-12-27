/** @file Check which dispatch may send when the event log returns a previously saved start. */
import { assert, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import type { AppendCommand, AppendResult } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';

import { catalogue, permit, publishedFixture, send } from './support/mcp-dispatch-fixture.ts';
import { remoteFixture } from './support/remote-mcp.ts';

const dispatchStart = z.object({
  type: z.literal('tool.dispatch_started'),
  subject: z.string(),
});

const routes = [
  [false, 'duplicate'], [true, 'duplicate'],
  [false, 'serialised'], [true, 'serialised'],
  [false, 'unpublished'],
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
    if (reply === 'unpublished')
    {
      const cause = new Error('The competing request failed before publication');
      attempt = { ...command, signal: AbortSignal.abort(cause) };
    }
    const second = await append(attempt);
    starts.push(second);
    if (reply === 'serialised')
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
    assert.strictEqual(starts[0]?.outcome?.kind, 'appended');
    if (reply === 'unpublished')
    {
      assert.strictEqual(starts[1]?.status, 'unavailable');
      const failure = { kind: 'transport_failure', possiblyPublished: false } as const;
      assert.deepEqual(starts[1]?.outcome, failure);
    }
    else
    {
      assert.strictEqual(starts[1]?.status, 'appended');
      assert.strictEqual(starts[1]?.outcome?.kind, 'duplicate_saved');
    }
    assert.strictEqual(response.status, 403);
    assert.strictEqual(replay.status, 403);
    const received = setup.received();
    assert.strictEqual(received, 0);
    if (destination)
      assert.lengthOf(destination.received, 0);
    const rows = await history(store, subject, 'test');
    assert.lengthOf(rows, 2);
    assert.strictEqual(rows[1]?.event.type, 'tool.dispatch_started');
  }
  finally
  {
    writer.mockRestore();
  }
}

it.each(routes)('cannot send or close another start, remote=%s, reply=%s', duplicateStart);
