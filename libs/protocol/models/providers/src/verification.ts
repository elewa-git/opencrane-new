/** @file Keep both sides of the provider test bound to the same fixed request. */

/** Use one small, fixed prompt so the gateway can reject a changed test request. */
export function testBody(model: string) {
  return { model, input: 'Reply with OK.', max_output_tokens: 16, stream: false,
    store: false, service_tier: 'default' };
}
