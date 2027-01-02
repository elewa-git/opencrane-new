/** @file Share the administrator’s provider check and the revision they reviewed. */

/** Keep the same command reference and revision when checking a missing result. */
export interface ReviewedCommand
{
  /** Match a retry to the administrator’s original request. */
  commandId: string;
  /** Refuse a request that refers to settings changed since review. */
  expectedRevision: number;
}

/** Keep a free verification separate from a priced request. */
export const CheckAction = {
  /** Check whether the provider can be reached without a model call. */
  Reachability: 'reachability',
  /** Use the specific model and price accepted by the administrator. */
  Test: 'test',
  /** Record a decision to continue without testing the model. */
  Skip: 'skip',
} as const;

/** Select a free check, a priced test or a decision to skip testing. */
export type CheckAction = typeof CheckAction[keyof typeof CheckAction];

/** Supply the pricing fields only for a model test with explicit consent. */
export interface VerificationCommand extends ReviewedCommand
{
  /** Tell the server which check the admin chose. */
  action: CheckAction;
  /** Identify the model to call during a priced test. */
  model?: string;
  /** Identify the prices shown before the admin agreed to the test. */
  priceTableId?: string;
  /** Record explicit agreement to the cost of this test. */
  consent?: true;
}
