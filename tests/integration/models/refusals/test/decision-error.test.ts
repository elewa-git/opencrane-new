import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { JetStreamApiError } from '@nats-io/jetstream';
import { createLogger } from '@opencrane/observability';
import { expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { fixture } from '@opencrane/models-runtime-fixture';
import { permit, prepare, send } from '@opencrane/models-mcp-fixture/dispatch';

const privateDetail = 'private-diagnostic-canary';
const unavailable = 'Current authority unavailable';
const refusedReply = 'Request refused or decision service unavailable';
const unavailableReply = 'Decision service unavailable';
const savedCause = new JetStreamApiError({ code: 503, err_code: 10008, description: privateDetail });
const wrapped = new Error(privateDetail, { cause: savedCause });
wrapped.name = 'JetStreamNotEnabled';

const invalid = z.string().safeParse(null);
if (invalid.success)
  throw new Error('Expected a validation failure');

const failures = [
  { label: 'schema failure', failure: invalid.error,
    status: 403, error: refusedReply, reason: 'invalid_request' },
  { label: 'non-error', failure: { message: unavailable, detail: privateDetail },
    status: 403, error: refusedReply, reason: 'decision_unavailable' },
  { label: 'access outage', failure: new Error(unavailable, { cause: privateDetail }),
    status: 503, error: unavailableReply, reason: 'iam_unavailable' },
  { label: 'store outage in the cause', failure: wrapped,
    status: 503, error: unavailableReply, reason: 'event_store_unavailable' },
  // A directly constructed ZodError does not inherit from the native Error class.
  { label: 'validation error', failure: new z.ZodError([]),
    status: 403, error: refusedReply, reason: 'invalid_request' },
];
const diagnostic = z.object({ requestId: z.string(), reason: z.string(), stage: z.string() });

/** Check the public reply and private reason for the same failed read. */
async function refusesFailedRead(example: typeof failures[number])
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  await setup.stopDispatch();
  const lines: string[] = [];
  /** Capture the real log so the check also detects a leaked cause. */
  function write(line: string)
  {
    lines.push(line);
  }
  const logger = createLogger('decision-failure', { level: 'warn', destination: { write } });
  const listener = await startTestDecision(setup.actor, setup.identity, setup.binding,
    { logger });
  onTestFinished(listener.close);
  const head = vi.spyOn(setup.nats.store, 'head');
  onTestFinished(head.mockRestore.bind(head));
  head.mockRejectedValueOnce(example.failure);

  const response = await fetch(listener.url + '/authorize', {
    method: 'POST', headers: setup.headers, body: '{}',
  });
  const requestId = response.headers.get('x-request-id');
  expect(requestId).toBeTruthy();
  expect(response.status).toBe(example.status);
  const refused = response.headers.get('x-opencrane-decision');
  expect(refused).toBe(example.status === 403 ? 'refused' : null);
  const reply = { requestId, error: example.error };
  await expect(response.json()).resolves.toStrictEqual(reply);
  expect(lines).toHaveLength(1);
  const line = z.string().parse(lines[0]);
  const entry = diagnostic.parse(JSON.parse(line));
  expect(entry).toStrictEqual({ requestId, stage: 'turn_history', reason: example.reason });
  expect(line).not.toContain(privateDetail);
  expect(setup.received()).toBe(0);
  expect(setup.actor.state.reservations).toHaveLength(0);
}

it.each(failures)('keeps a $label private when reading turn history', refusesFailedRead);

const memoryReason = 'memory_context_unavailable';
const dispatchFailures = [
  { label: 'recorded memory refusal', failure: new LoadedMemoryRefused({ cause: privateDetail }),
    body: { reason: memoryReason } },
  { label: 'non-error with the same message', failure: { message: memoryReason }, body: {} },
];

/** Pass only the original memory refusal through the dispatcher's private diagnostic check. */
async function rejectsDispatch(example: typeof dispatchFailures[number])
{
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup), 30_000);
  const headers = await prepare(setup);
  const token = await permit(setup, headers);
  const admit = vi.spyOn(setup.actor, 'admitDispatch');
  onTestFinished(admit.mockRestore.bind(admit));
  admit.mockRejectedValueOnce(example.failure);
  const response = await send(setup, token);
  expect(admit).toHaveBeenCalledTimes(1);
  expect(response.status).toBe(403);
  expect(response.headers.get('x-opencrane-decision')).toBe('refused');
  await expect(response.json()).resolves.toStrictEqual(example.body);
  expect(setup.received()).toBe(0);
}

it.each(dispatchFailures)('keeps the public response to a $label on dispatch', rejectsDispatch);
