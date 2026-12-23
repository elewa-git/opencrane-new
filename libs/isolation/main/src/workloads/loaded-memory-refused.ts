export class LoadedMemoryRefused extends Error {
  /** Give callers the same refusal for unavailable keys and unavailable context. */
  constructor(options?: ErrorOptions) {
    super('memory_context_unavailable', options);
  }
}
