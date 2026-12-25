/** @file Give the instance routes and workers one recognisable refusal class. */

/** Tell the route how much it can disclose about a refused tool request. */
export const McpInstanceRefusal = {
  /** Hide an instance that is missing or belongs to another member. */
  Reference: 'reference',
  /** The checked run, worker or revision changed. */
  Conflict: 'conflict',
  /** No approved workload and profile can be started. */
  Unavailable: 'profile_or_admission_unavailable',
} as const;

/** Identify a refused change without sending details of another member’s tool to the caller. */
export class McpInstanceRefused extends Error
{
  /** Let the route distinguish a stale request from an instance the caller cannot see. */
  readonly reason: typeof McpInstanceRefusal[keyof typeof McpInstanceRefusal];

  /** Keep the refusal category separate from details intended for the caller. */
  constructor(reason: McpInstanceRefused['reason'], message: string)
  {
    super(message);
    this.reason = reason;
  }
}
