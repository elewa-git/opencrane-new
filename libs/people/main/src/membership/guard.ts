/** @file Distinguish a refused member request from a delay in applying or checking access. */

/** Tell callers whether to stop, wait for access to take effect or try again later. */
export const MemberAccessStatus = {
  /** This member cannot perform the requested operation. */
  Refused: 'refused',
  /** The projection has not yet applied the latest permission change. */
  Applying: 'access_applying',
  /** A dependency could not finish the access check. */
  Unavailable: 'unavailable',
} as const;

type MemberStatus = typeof MemberAccessStatus[keyof typeof MemberAccessStatus];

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
