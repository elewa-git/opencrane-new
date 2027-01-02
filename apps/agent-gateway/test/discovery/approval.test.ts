/** @file Keep each catalogue read bound to the request sent by Gateway. */
import { rejects } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { assert, it, vi } from 'vitest';

import type {
  CatalogueReference, CatalogueReply,
} from '@opencrane/tools-catalogue-approval/reference.types';

import { requireCataloguePage } from '../../src/discovery/approval.ts';

const wire = {
  Discover: 'server/discover',
  List: 'tools/list',
  Install: 'catalogue.install.v1',
  Refresh: 'catalogue.refresh.v1',
} as const;
const job = {
  silo: 'test',
  serverId: 'registered',
  registrationId: 'registration',
  registrationSequence: 17,
  policyRevision: 23,
  operation: wire.Refresh,
};

async function distinctPages()
{
  const requests: CatalogueReference[] = [];
  const lease = new AbortController();

  function approve(input: CatalogueReference)
  {
    requests.push(input);
    return Promise.resolve({ ...input, approved: true });
  }

  const methods = [wire.Discover, wire.List, wire.List];
  for (const method of methods)
    await requireCataloguePage(approve, job, method, lease.signal);

  const ids = new Set<string>();
  assert.lengthOf(requests, methods.length);
  for (const [index, request] of requests.entries())
  {
    const { requestId, ...details } = request;
    ids.add(requestId);
    const method = methods[index];
    assert.isDefined(method);
    assert.deepEqual(details, { ...job, method });
  }
  assert.strictEqual(ids.size, requests.length);
}
it('asks again for every page without including a locator or cursor', distinctPages);

const substitutions: Partial<CatalogueReply>[] = [
  { approved: false },
  { operation: wire.Install },
  { method: wire.Discover },
  { silo: 'another' },
  { serverId: 'another' },
  { requestId: randomUUID() },
  { registrationId: 'other' },
  { registrationSequence: 22 },
  { policyRevision: 24 },
];

async function refusesMismatches()
{
  const lease = new AbortController();
  for (const change of substitutions)
  {
    function substitute(input: CatalogueReference)
    {
      // A callback cannot make a changed reply match by editing its argument.
      Object.assign(input, change);
      return Promise.resolve({ ...input, approved: true, ...change });
    }

    await rejects(requireCataloguePage(substitute, job, wire.List, lease.signal));
  }
}
it('refuses denial and a change to any echoed field even after mutation', refusesMismatches);

async function refusesExtraReplyFields()
{
  const lease = new AbortController();

  function extra(input: CatalogueReference)
  {
    return Promise.resolve({ ...input, approved: true, cursor: 'another' });
  }

  await rejects(requireCataloguePage(extra, job, wire.List, lease.signal));
}
it('refuses extra fields even on a matching positive reply', refusesExtraReplyFields);

async function cancelsApproval()
{
  const lease = new AbortController();
  let calls = 0;
  const pending = Promise.withResolvers<CatalogueReply>();
  const received: AbortSignal[] = [];

  function hold(_request: CatalogueReference, signal: AbortSignal)
  {
    calls++;
    received.push(signal);
    return pending.promise;
  }

  const first = requireCataloguePage(hold, job, wire.Discover, lease.signal);
  lease.abort();
  await rejects(first);
  await rejects(requireCataloguePage(hold, job, wire.List, lease.signal));
  assert.strictEqual(calls, 1);
  assert.isTrue(received[0]?.aborted);
}
it('cancels outstanding work and never resends on an expired lease', cancelsApproval);

async function refusesDelayedReply()
{
  const lease = new AbortController();
  const pending = Promise.withResolvers<CatalogueReply>();
  const received: AbortSignal[] = [];

  function hold(_request: CatalogueReference, signal: AbortSignal)
  {
    received.push(signal);
    return pending.promise;
  }

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try
  {
    const attempt = requireCataloguePage(hold, job, wire.List, lease.signal);
    const refusal = rejects(attempt);
    await vi.advanceTimersByTimeAsync(2_000);
    await refusal;
    assert.isTrue(received[0]?.aborted);
    assert.isFalse(lease.signal.aborted);
  }
  finally
  {
    vi.useRealTimers();
  }
}
it('stops after two seconds without cancelling the wider lease', refusesDelayedReply);
