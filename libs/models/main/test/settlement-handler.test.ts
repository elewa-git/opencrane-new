import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { envelope } from '@opencrane/event-store/model-event';
import { effectObservedDataSchema, effectResolvedDataSchema } from '@opencrane/events-effects';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { settlementHandler } from '../src/budgets/settlement/settlement-handler.ts';

const base = 'http://127.0.0.1:3001';
const handler = settlementHandler(base);

/** Only the queue should write the receipt for a successful delivery. */
function refuseQuery(): never
{
  throw new Error('Unexpected SQL query');
}

const transaction = { query: refuseQuery };

/** Each example supplies its own response from the decision service. */
function restoreRequest()
{
  vi.restoreAllMocks();
}

afterEach(restoreRequest);

/** Accept only the routing fields, never a reported amount or a resolution. */
function checkRequest(request: RequestInit | undefined,
  expected: { permitId: string; eventId: string } | { subject: string; eventId: string })
{
  expect(request?.method).toBe('POST');
  expect(request?.headers).toStrictEqual({ 'content-type': 'application/json' });
  expect(request?.signal).toBeInstanceOf(AbortSignal);
  if (typeof request?.body !== 'string')
    throw new Error('Missing settlement body');
  const body = z.json().parse(JSON.parse(request.body));
  expect(body).toStrictEqual(expected);
}

/** Preserve a non-empty recorded permit even when the endpoint will reject its spelling. */
async function forwardsEffectReferences()
{
  const permitId = 'existing:permit';
  const report = effectObservedDataSchema.parse(getEventDefinition('effect.observed')?.example);
  const decision = effectResolvedDataSchema.parse(getEventDefinition('effect.resolved')?.example);
  const subject = 'effect-existing';
  const observed = envelope('test', subject, 'effect.observed', { ...report, permitId });
  const resolved = envelope('test', subject, 'effect.resolved', { ...decision, permitId });
  for (const change of [observed, resolved])
  {
    const send = vi.spyOn(globalThis, 'fetch');
    send.mockResolvedValue(new Response());
    await handler.handle(change, transaction);
    expect(send).toHaveBeenCalledOnce();
    const [url, request] = send.mock.calls[0]!;
    expect(url).toBe(base + '/settle');
    checkRequest(request, { permitId, eventId: change.id });
    send.mockRestore();
  }
}

it('passes the recorded permit and event id to the decision service', forwardsEffectReferences);

/** A computer loss names a stream and has no permit at all. */
async function forwardsComputerLoss()
{
  const loss = envelope('test', 'computer-assistant', 'computer.lost', {
    assistantId: 'assistant', computerId: 'computer',
  });
  const send = vi.spyOn(globalThis, 'fetch');
  send.mockResolvedValue(new Response());
  await handler.handle(loss, transaction);
  expect(send).toHaveBeenCalledOnce();
  const [url, request] = send.mock.calls[0]!;
  expect(url).toBe(base + '/computer-lost');
  checkRequest(request, { subject: loss.subject, eventId: loss.id });
}

it('forwards a lost computer without requiring or inventing a permit', forwardsComputerLoss);

/** A denied reference must leave the job unfinished so its original retry applies. */
async function keepsFailureVisible()
{
  const report = effectObservedDataSchema.parse(getEventDefinition('effect.observed')?.example);
  const change = envelope('test', 'effect-permit_1', 'effect.observed', report);
  const send = vi.spyOn(globalThis, 'fetch');
  send.mockResolvedValue(new Response(null, { status: 400 }));
  await expect(handler.handle(change, transaction)).rejects.toThrow('Budget settlement unavailable');
  expect(send).toHaveBeenCalledOnce();
}

it('keeps a failed settlement visible to the queue', keepsFailureVisible);
