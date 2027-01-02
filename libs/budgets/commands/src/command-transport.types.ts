/** @file Describe one private identity for a spending change or a settlement reference. */

/** Supply only the key and certificate of this peer and its installation's budget authority. */
export interface BudgetCommandCredentials
{
  /** Trust only the public issuer for this exchange. */
  readonly ca: Buffer;
  /** Identify the client or the leased writer to the other peer. */
  readonly cert: Buffer;
  /** Keep this role's private key with its owner. */
  readonly key: Buffer;
}
