import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { it, onTestFinished, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { computerTokenAudience, tokenIssuer, type IssuedToken } from '@opencrane/auth-tokens';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { until } from '@opencrane/authz-fixture';
import { SandboxClient } from '../../src/worker/sandbox.ts';
import { envelope } from '@opencrane/event-store/model-event';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { history, resumeComputer } from '@opencrane/computers-lifecycle';
import { watchComputers } from '@opencrane/computers-lifecycle/watch';

const privateKeyEncoding = 'pkcs8';
const publicKeyEncoding = 'spki';
const systemPrincipal = 'system';
const failedComputer = 'broken';
const healthyComputer = 'healthy';
const suspendedPod = 'Suspended';
const stateRead = 'state';
const modeUpdate = 'mode';
const refusalStream = 'view-refusal';
const sessionStream = 'view-view_1';
const textMessage = 'text';

async function wakeFixture()
{
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/wake-test-`);
  async function close()
  {
    vi.restoreAllMocks();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
  onTestFinished(close);
  const key = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: privateKeyEncoding, format: 'pem' },
    publicKeyEncoding: { type: publicKeyEncoding, format: 'pem' },
  });
  const privateKeyPath = `${directory}/key.pem`;
  await writeFile(privateKeyPath, key.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({ privateKeyPath, issuer: 'https://wake.test/' });
  const kube = new SandboxClient('/unused-test-kubeconfig', 'test');
  const store = nats.store;

  async function record(assistantId: string, computerId: string, type: string, extra: EventPayload)
  {
    const subject = `computer-${assistantId}`;
    const rows = await history(store, subject);
    const expectedSequence = rows.at(-1)?.sequence ?? 0;
    const now = new Date();
    const event = {
      id: randomUUID(), commandId: randomUUID(), type, subject, silo: 'test', source: 'test',
      time: now.toISOString(), principal: { kind: systemPrincipal, id: 'test' } as const,
      data: { assistantId, computerId, ...extra },
    };
    const result = await store.append({ event, expectedSequence });
    assert.equal(result.status, 'appended');
  }

  async function observe(
    idleMs: number,
    deliver: (computerId: string, token: IssuedToken) => Promise<void>,
    check: () => Promise<void>,
  )
  {
    const stop = new AbortController();
    const options = { silo: 'test', idleMs, signal: stop.signal };
    async function checkAndStop()
    {
      try
      {
        await check();
      }
      finally
      {
        stop.abort();
      }
    }
    const watcher = watchComputers(store, kube, tokens, deliver, options);
    await Promise.all([watcher, checkAndStop()]);
  }

  return { store, tokens, kube, record, observe };
}

async function refusesReplacementPass()
{
  const { store, tokens } = await wakeFixture();
  const subject = 'computer-assistant';
  const claimData = {
    assistantId: 'assistant', computerId: 'replacement', generation: 2, tokenId: 'token:replacement',
  };
  const claim = envelope('test', subject, claimed, claimData);
  const first = await store.append({ expectedSequence: 0, event: claim });
  assert.equal(first.status, 'appended');
  const readyData = {
    assistantId: 'assistant', computerId: 'replacement', generation: 2, podUid: 'replacement-pod',
  };
  const started = envelope('test', subject, ready, readyData);
  const second = await store.append({ expectedSequence: 1, event: started });
  assert.equal(second.status, 'appended');
  const issue = vi.spyOn(tokens, 'computer');
  const expected = { computerId: 'original', generation: 1 };
  const resumed = resumeComputer(store, tokens, 'test', 'assistant', expected);
  await assert.rejects(resumed, /Computer identity changed/u);
  assert.equal(issue.mock.calls.length, 0);
  const rows = await history(store, subject);
  assert.equal(rows.length, 2);
}

it('does not issue a wake pass for a replacement computer', refusesReplacementPass);

const operations = [stateRead, modeUpdate] as const;

async function isolateFailure(operation: typeof operations[number])
{
  const { kube, record, observe } = await wakeFixture();
  for (const id of [failedComputer, healthyComputer])
  {
    await record(id, id, claimed, { generation: 1, tokenId: `token:${id}` });
    await record(id, id, ready, {
      generation: 1, podUid: `pod-${id}`, sandboxUid: `sandbox-${id}`,
    });
  }
  let attempts = 0;
  let deliveries = 0;

  function failBroken(id: string)
  {
    if (id !== failedComputer)
      return;
    attempts++;
    if (attempts === 1)
      throw new Error('NotFound');
    throw new Error('Kubernetes temporarily unavailable');
  }

  function state(id: string)
  {
    if (operation === stateRead)
      failBroken(id);
    const running = {
      uid: `sandbox-${id}`, podUid: `pod-${id}`, ready: true, suspended: false,
    };
    return Promise.resolve(running);
  }

  function mode(id: string)
  {
    if (operation === modeUpdate)
      failBroken(id);
    return Promise.resolve();
  }

  function delivered(id: string)
  {
    assert.equal(id, healthyComputer);
    deliveries++;
    return Promise.resolve();
  }

  function retriedAndDelivered()
  {
    return attempts >= 2 && deliveries >= 1;
  }

  function waitForDelivery()
  {
    return until(retriedAndDelivered, deliveryLimitMs);
  }

  const claims = vi.spyOn(kube, 'claim');
  claims.mockRejectedValue(new Error('Existing bindings must skip claim repair'));
  const reads = vi.spyOn(kube, 'state');
  reads.mockImplementation(state);
  const modes = vi.spyOn(kube, 'mode');
  modes.mockImplementation(mode);
  await observe(keepAwakeMs, delivered, waitForDelivery);
  assert.ok(attempts >= 2);
}

it.each(operations)('keeps watching other computers when Kubernetes %s fails', isolateFailure);

async function resumeAfterOldPodStops()
{
  const { store, tokens, kube, record, observe } = await wakeFixture();
  const subject = 'computer-assistant';
  await record('assistant', 'computer', claimed, { generation: 1, tokenId: 'token:initial' });
  await record('assistant', 'computer', ready, {
    generation: 1, podUid: 'old-pod', sandboxUid: 'sandbox',
  });
  await record('assistant', 'computer', suspended, {});
  const rotated = await resumeComputer(store, tokens, 'test', 'assistant');
  const claims = vi.spyOn(kube, 'claim');
  claims.mockRejectedValue(new Error('Claim endpoint unavailable'));
  let podUid: string | undefined = 'old-pod';
  let delivered = false;
  const oldPodStopped = Promise.withResolvers<void>();

  function state()
  {
    const details = { uid: 'sandbox', ready: true, suspended: false, ...(podUid ? { podUid } : {}) };
    return Promise.resolve(details);
  }

  async function setMode(_name: string, desired: Parameters<SandboxClient['mode']>[1])
  {
    const rows = await history(store, subject);
    const current = rows.at(-1);
    assert.equal(current?.event.type, 'computer.resumed');
    if (desired === suspendedPod)
    {
      podUid = undefined;
      oldPodStopped.resolve();
      return;
    }
    podUid = 'new-pod';
  }

  async function receive(_name: string, token: IssuedToken)
  {
    assert.equal(podUid, 'new-pod');
    const verified = await tokens.verify(token.value, computerTokenAudience, rotated.id);
    assert.notEqual(verified, undefined);
    delivered = true;
  }

  function received()
  {
    return delivered;
  }

  async function checkOrder()
  {
    await oldPodStopped.promise;
    assert.equal(delivered, false);
    await until(received, deliveryLimitMs);
  }

  const reads = vi.spyOn(kube, 'state');
  reads.mockImplementation(state);
  const modes = vi.spyOn(kube, 'mode');
  modes.mockImplementation(setMode);
  await observe(keepAwakeMs, receive, checkOrder);
  const rows = await history(store, subject);
  const last = rows.at(-1);
  assert.partialDeepStrictEqual(last?.event, {
    type: ready, data: { podUid: 'new-pod', generation: 1 },
  });
}

it('resumes a bound computer when the claim endpoint is unavailable, after the old Pod is gone',
  resumeAfterOldPodStops);

const viewStarted = 'computer.view_started';
const viewStopped = 'computer.view_stopped';
const viewRefused = 'computer.view_refused';
const claimed = 'computer.claimed';
const ready = 'computer.ready';
const suspended = 'computer.suspended';
const directConversation = 'direct';
const humanAuthor = 'human';
const deliveryLimitMs = 3_000;
const keepAwakeMs = 600_000;

async function replayDesktopActivity()
{
  const { store, tokens, kube, observe } = await wakeFixture();
  const subject = 'computer-asst_1';
  const state = vi.spyOn(kube, 'state');
  state.mockResolvedValue({ uid: 'sandbox', podUid: 'pod', ready: true, suspended: false });
  const mode = vi.spyOn(kube, 'mode');
  mode.mockResolvedValue();
  let deliveries = 0;

  async function append(stream: string, type: string, data: EventPayload)
  {
    const rows = await history(store, stream);
    const expectedSequence = rows.at(-1)?.sequence ?? 0;
    const event = envelope('test', stream, type, data);
    const result = await store.append({ event, expectedSequence });
    assert.equal(result.status, 'appended');
  }

  async function deliver(_id: string, token: Awaited<ReturnType<typeof tokens.computer>>)
  {
    const verified = await tokens.verify(token.value, computerTokenAudience, 'token:test');
    assert.notEqual(verified, undefined);
    deliveries++;
  }

  async function waitForDelivery(before: number)
  {
    function delivered()
    {
      return deliveries > before;
    }
    await until(delivered, deliveryLimitMs);
  }

  async function checkViewAudits()
  {
    await waitForDelivery(0);
    for (const type of [viewStarted, viewStopped, viewRefused])
    {
      const stream = type === viewRefused ? refusalStream : sessionStream;
      const definition = getEventDefinition(type);
      assert.ok(definition);
      await append(stream, type, definition.example);
      await waitForDelivery(deliveries);
    }
  }

  async function waitForSuspension()
  {
    async function isSuspended()
    {
      const rows = await history(store, subject);
      return rows.at(-1)?.event.type === suspended;
    }
    await until(isSuspended, deliveryLimitMs);
  }

  const computer = { assistantId: 'asst_1', computerId: 'computer_1', generation: 1 };
  await append(subject, claimed, { ...computer, tokenId: 'token:test' });
  await append(subject, ready, { ...computer, podUid: 'pod' });
  const conversation = {
    conversationId: 'direct', createdBy: 'alice', mode: directConversation, participantIds: ['alice', 'bob'],
  };
  await append('conversation-direct', 'conversation.created', conversation);
  const message = {
    conversationId: 'direct', authorId: 'alice', authorKind: humanAuthor, contentType: textMessage,
    utterance: 'A saved direct message',
  };
  await append('conversation-direct', 'message.posted', message);
  await observe(keepAwakeMs, deliver, checkViewAudits);
  // A restarted worker reads the same history before deciding to suspend the Computer.
  await observe(0, deliver, waitForSuspension);
  const rows = await history(store, subject);
  const types: string[] = [];
  for (const row of rows)
    types.push(row.event.type);
  assert.deepEqual(types, [claimed, ready, suspended]);
}

it('keeps reconciling computers beside human conversations and view audits after restart',
  replayDesktopActivity);
