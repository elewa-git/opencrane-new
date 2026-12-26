/** @file Exercise shutdown with a saved night still being processed on the private port. */
import { assert, it } from 'vitest';

import type { PrepareNight } from '@opencrane/memory-preparation/types';

import { startMaintenance } from '../src/maintenance-listener.ts';

/** A second shutdown request must wait for the same accepted work. */
async function drainsAcceptedNight()
{
  const accepted = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  async function prepare(scope: string, night: string): ReturnType<PrepareNight>
  {
    assert.equal(scope, 'team');
    assert.equal(night, 'night');
    accepted.resolve();
    await finish.promise;
    return { outcome: 'prepared' };
  }

  const listener = await startMaintenance(prepare, 0);
  try
  {
    const method = 'POST';
    const body = JSON.stringify({ scopeId: 'team', nightId: 'night' });
    const request = { method, body };
    const wrong = await fetch(listener.url + '/providers/verify', request);
    assert.equal(wrong.status, 404);
    await wrong.body?.cancel();
    const result = fetch(listener.url + '/maintenance/prepare', request);
    await accepted.promise;
    const stopped = listener.close();
    assert.strictEqual(listener.close(), stopped);
    finish.resolve();
    const response = await result;
    assert.equal(response.status, 200);
    const reply = await response.text();
    assert.equal(reply, '{}');
    await stopped;
  }
  finally
  {
    finish.resolve();
    await listener.close();
  }
}

it('drains accepted nightly work without accepting service commands', drainsAcceptedNight);
