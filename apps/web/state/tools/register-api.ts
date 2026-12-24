/** @file Request the organisation register and check the list shared by both integration screens. */

import { integrationsResponseSchema, type IntegrationsResponse } from '@opencrane/protocol';

/** Submit one registration or check its progress through the organisation API. */
export const registrationsUrl = '/api/org/integrations';

/** Let the caller handle a refusal before reading any protected rows. */
export function requestIntegrationRegister(signal: AbortSignal): Promise<Response>
{
  const headers = { accept: 'application/json' };
  const request = { headers, signal };
  return fetch(registrationsUrl, request);
}

/** Reject malformed rows or an invalid check time before replacing the last successful read. */
export async function readIntegrationRegister(response: Response): Promise<IntegrationsResponse>
{
  return integrationsResponseSchema.parse(await response.json());
}
