/** @file Keep both sides of the provider test bound to the same fixed request. */

/** Use this identity on the budget reservation and when reading the saved verification attempt. */
export const verificationAgentId = 'provider-verification';

/** Stop waiting for the gateway before the recovery worker can close an unsent test. */
export const providerCheckTimeoutMs = 15_000;

const confirmationRequest = 'Reply with OK.';
const outputTokenLimit = 16;
const serviceTier = 'default';

/** Keep the wire order stable so admission can reject any change to the agent's test request. */
export function testBody(model: string)
{
  return {
    model,
    input: confirmationRequest,
    max_output_tokens: outputTokenLimit,
    stream: false,
    store: false,
    service_tier: serviceTier,
  };
}
