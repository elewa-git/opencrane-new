/** @file Distinguish a refused member request from a delay in applying or checking access. */
type MemberStatus = 'refused' | 'access_applying' | 'unavailable';

/** Give callers a safe response while retaining the underlying error for logs. */
export class MemberRefusal extends Error {
  /** Distinguish missing credentials, refusal, pending access and service failure. */
  readonly statusCode: 401 | 403 | 425 | 503;
  /** Explain whether the caller can try the same request later. */
  readonly status: MemberStatus;

  /** Keep the cause available to the caller without putting it in the response status. */
  constructor(
    statusCode: 401 | 403 | 425 | 503,
    status: MemberStatus,
    options?: ErrorOptions,
  ) {
    super(status, options);
    this.name = 'MemberRefusal';
    this.statusCode = statusCode;
    this.status = status;
  }
}
