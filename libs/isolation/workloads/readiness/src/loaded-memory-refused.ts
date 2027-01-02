/** @file Give personal Memory checks a common failure for unavailable context or keys. */

/** Carry the cause inside the service while keeping the public message safe for the member. */
export class LoadedMemoryRefused extends Error {
  /** Give callers the same refusal for unavailable keys and unavailable context. */
  constructor(options?: ErrorOptions) {
    super('memory_context_unavailable', options);
  }
}
