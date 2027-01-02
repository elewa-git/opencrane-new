/** @file Explain why a change to model or tool access was refused or left uncertain. */
/** Report that the saved result needs checking before another request. */
export class ChangeUnknown extends Error {}
type TargetReason = 'model_unavailable' | 'target_unavailable' | 'target_changed';
/** Keep the exact refusal reason for the model or tool grant. */
export class TargetConflict extends Error {
  /** Tell the administrator what became unavailable or changed. */
  readonly reason: TargetReason;

  /** Preserve the reason for both the HTTP reply and the error message. */
  constructor(reason: TargetReason) {
    super(reason);
    this.reason = reason;
  }
}
