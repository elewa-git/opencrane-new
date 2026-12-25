/** @file Give the instance routes and workers one recognisable refusal class. */

/** Identify a refused change without sending details of another member’s tool to the caller. */
export class McpInstanceRefused extends Error {
  /** Let the route distinguish a stale request from an instance the caller cannot see. */
  readonly reason: 'reference' | 'conflict' | 'profile_or_admission_unavailable';

  /** Keep the refusal category separate from details intended for the caller. */
  constructor(reason: McpInstanceRefused['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}
