/** @file Describe exactly one private identity for changing a spending limit. */

/** Supply only the key and certificate of this peer and its installation's budget authority. */
export interface BudgetCommandCredentials
{
  /** Trust the dedicated public issuer for budget changes only. */
  readonly ca: Buffer;
  /** Identify the Gateway client or the leased writer to the other peer. */
  readonly cert: Buffer;
  /** Keep this role's private key with its owner. */
  readonly key: Buffer;
}
