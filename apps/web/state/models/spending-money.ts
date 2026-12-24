/** @file Format euro cents for account balances, personal chat and spending reviews. */

/** Display whole cents as euros without rounding through a floating-point conversion. */
export function money(cents: number): string {
  const euros = Math.trunc(cents / 100);
  const remainder = String(cents % 100).padStart(2, '0');
  return `€${euros}.${remainder}`;
}
