/** @file Send a single consented, budgeted model test to the silo's Agent Gateway. */
import { providerCheckTimeoutMs, testBody } from '@opencrane/protocol-models-providers/verification';

const testPath = '/providers/openai/test';

/**
 * Send the fixed test once. Supply the installed gateway address and the signed attempt
 * whose model, permission and budget reservation the gateway must check before dispatch.
 * Leave redirects and uncertain outcomes to the caller so a test can never send twice.
 */
export async function sendProviderTest(
  gatewayUrl: string,
  model: string,
  permission: string,
  command: string,
  reservationId: string,
): Promise<Response>
{
  if (!permission)
    throw new Error('Provider test requires permission');
  if (!command)
    throw new Error('Provider test requires a signed command');
  if (!reservationId)
    throw new Error('Provider test requires a budget reservation');

  const headers = {
    'x-provider-token': permission,
    'x-provider-command': command,
    'x-provider-reservation': reservationId,
    'content-type': 'application/json',
  };
  const payload = testBody(model);
  const body = JSON.stringify(payload);
  const signal = AbortSignal.timeout(providerCheckTimeoutMs);
  const request: RequestInit = { method: 'POST', headers, body, signal, redirect: 'manual' };
  return fetch(gatewayUrl + testPath, request);
}
