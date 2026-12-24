/** @file Format euro cents for account balances, personal chat and spending reviews. */

/** Display whole cents as euros without rounding through a floating-point conversion. */
export function money(cents: number): string
{
  const centsPerEuro = 100;
  const fractionDigits = 2;
  const euros = Math.trunc(cents / centsPerEuro);
  const fraction = String(cents % centsPerEuro);
  const remainder = fraction.padStart(fractionDigits, '0');
  return `€${euros}.${remainder}`;
}
