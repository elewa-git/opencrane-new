import { afterEach, expect, it, vi } from 'vitest';
import type { ProviderFailure } from './provider-api.types';
import { mayForgetSetupCommand, readProviderChange, sendProviderCommand } from './provider-api';

const url = '/api/org/providers/one/verify';
const command = {
  commandId: 'change-one', expectedRevision: 2, action: 'reachability',
} as const;

function restore()
{
  vi.unstubAllGlobals();
}

afterEach(restore);

function respond(response: Response)
{
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockResolvedValue(response);
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

async function checkRefusal(status: number, kind: string)
{
  const signal = new AbortController().signal;
  const response = new Response('{', { status });
  const fetcher = respond(response);
  const result = await sendProviderCommand(url, command, signal);
  const expected = kind === 'failed' ? { kind, status } : { kind };
  expect(result).toEqual(expected);
  expect(response.bodyUsed).toBe(false);
  expect(fetcher).toHaveBeenCalledOnce();
}

it.each<[number, string]>([
  [201, 'failed'],
  [400, 'invalid'],
  [401, 'access'],
  [404, 'not_found'],
  [409, 'conflict'],
  [425, 'failed'],
  [503, 'failed'],
])('keeps HTTP %i as %s without reading its body or repeating a command', checkRefusal);

async function checkForbidden(body: string, kind: string, reason?: string)
{
  const signal = new AbortController().signal;
  const response = new Response(body, { status: 403 });
  const fetcher = respond(response);
  const result = await readProviderChange('one', command.commandId, signal);
  const expected = reason ? { kind, reason } : { kind };
  expect(result).toEqual(expected);
  expect(fetcher).toHaveBeenCalledOnce();
}

it.each<[string, string, string?]>([
  ['{"reason":"unknown_price","other":true}', 'unpriced'],
  ['{"reason":"permission_denied"}', 'forbidden', 'permission_denied'],
  ['{"reason":"connection_not_ready"}', 'forbidden', 'connection_not_ready'],
  ['{"reason":"model_not_enabled"}', 'forbidden', 'model_not_enabled'],
  ['{"reason":"new_reason"}', 'forbidden'],
  ['{"reason":1}', 'forbidden'],
  ['null', 'forbidden'],
  ['{', 'forbidden'],
])('checks a forbidden reply for a recognised price or access reason (%s)', checkForbidden);

async function checkLostReceipt(body: string)
{
  const signal = new AbortController().signal;
  const fetcher = respond(new Response(body));
  const result = await sendProviderCommand(url, command, signal);
  expect(result).toEqual({ kind: 'failed' });
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, {
    method: 'POST', signal, headers: { 'content-type': 'application/json' },
    body: JSON.stringify(command),
  });
}

it.each(['{', 'null', '{"status":"appended","revision":"wrong"}'])(
  'never repeats the original change after an unusable receipt (%s)', checkLostReceipt);

function checkPending(kind: ProviderFailure['kind'], expected: boolean)
{
  expect(mayForgetSetupCommand(kind)).toBe(expected);
}

it.each<[ProviderFailure['kind'], boolean]>([
  ['failed', false],
  ['access', false],
  ['unpriced', true],
  ['forbidden', true],
  ['invalid', true],
  ['conflict', true],
  ['not_found', true],
])('decides whether a setup command can be forgotten after %s', checkPending);
