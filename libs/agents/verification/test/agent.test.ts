/** @file Pin the verification agent's one outbound request without using a provider account. */
import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';

import { it, vi } from 'vitest';

import { sendProviderTest } from '../src/agent.ts';

const gatewayUrl = 'https://gateway.invalid';
const model = 'gpt-6-luna';
const permit = 'test-permit';
const attempt = Buffer.from('{"providerId":"primary","commandId":"check","consent":true}');
const command = attempt.toString('base64url');
const reservation = '770883b2-3d49-409c-b94d-55a70b047b8a';

/** Capture the actual request and ensure a redirect cannot forward the signed command. */
async function checksPaidRequest()
{
  const network = vi.spyOn(globalThis, 'fetch');
  try {
    const redirect = Response.redirect('https://elsewhere.invalid', 307);
    network.mockResolvedValue(redirect);
    const reply = await sendProviderTest(gatewayUrl, model, permit, command, reservation);
    strictEqual(reply, redirect);
    strictEqual(network.mock.calls.length, 1);
    const [url, request] = network.mock.calls[0]!;
    strictEqual(url, 'https://gateway.invalid/providers/openai/test');
    strictEqual(request?.method, 'POST');
    strictEqual(request?.redirect, 'manual');
    strictEqual(request?.signal instanceof AbortSignal, true);
    const headers = {
      'x-provider-token': permit,
      'x-provider-command': command,
      'x-provider-reservation': reservation,
      'content-type': 'application/json',
    };
    deepStrictEqual(request?.headers, headers);
    const expected = '{"model":"gpt-6-luna","input":"Reply with OK.","max_output_tokens":16,' +
      '"stream":false,"store":false,"service_tier":"default"}';
    strictEqual(request?.body, expected);
  } finally {
    network.mockRestore();
  }
}

/** Stop incomplete attempts before opening the gateway connection. */
async function refusesIncompleteAttempt()
{
  const network = vi.spyOn(globalThis, 'fetch');
  try {
    const refused = new Error('Unexpected network request');
    network.mockRejectedValue(refused);
    const withoutBudget = sendProviderTest(gatewayUrl, model, permit, command, '');
    await rejects(withoutBudget, /reservation/);
    const withoutPermission = sendProviderTest(gatewayUrl, model, '', command, reservation);
    await rejects(withoutPermission, /permission/);
    const withoutCommand = sendProviderTest(gatewayUrl, model, permit, '', reservation);
    await rejects(withoutCommand, /command/);
    strictEqual(network.mock.calls.length, 0);
  } finally {
    network.mockRestore();
  }
}

it('sends only the fixed test through the gateway and returns redirects unchanged', checksPaidRequest);
it('requires a permission, signed command and reservation before sending', refusesIncompleteAttempt);
