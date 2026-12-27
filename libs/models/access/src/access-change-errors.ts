/** Report that the saved result needs checking before another request. */
export class ChangeUnknown extends Error {}
type TargetReason = 'model_unavailable' | 'target_unavailable' | 'target_changed';
/** Keep the exact refusal reason for the model or tool grant. */
export class TargetConflict extends Error {
  readonly reason: TargetReason;

  /** Preserve the reason for both the HTTP reply and the error message. */
  constructor(reason: TargetReason) {
    super(reason);
    this.reason = reason;
  }
}
