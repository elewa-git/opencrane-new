/** @file Price model usage with the saved tariff so late receipts keep the original charge. */

// Pinned standard USD prices, 2 October 2026, at the existing EUR 95/100 planning FX.
// Integer euro cents per billion tokens retain the $0.125 cache-write rate exactly.
/** Save this tariff ID with new reservations so replay can verify their prices. */
export const priceTableId = 'openai-2026-10-02-all-eur95';
/** Use the lower tier up to and including this total input token count. */
export const shortContextTokens = 272_000;
const perTokens = 1_000_000_000;
/** Apply the saved exchange rate once when building the table. */
function rates(input: number, cached: number | null, writes: number | null, output: number) {
  return { inputCents: input * 95, cachedInputCents: cached === null ? null : cached * 95,
    cacheWriteCents: writes === null ? null : writes * 95, outputCents: output * 95 };
}
// USD thousandths per million tokens; this is the only price data to update.
/** Offer active models for new calls and keep retired prices for unsettled calls. */
export const models = [
  { id: 'gpt-6-astra', short: rates(10000, 1000, 12500, 50000), long: rates(20000, 2000, 25000, 75000) },
  { id: 'gpt-6.1-sol', short: rates(2000, 100, 2500, 10000), long: rates(4000, 200, 5000, 15000) },
  { id: 'gpt-6-luna', short: rates(100, 10, 125, 500), long: rates(200, 20, 250, 750) },
  { id: 'gpt-6-sol', short: rates(2000, 200, 2500, 10000), long: rates(4000, 400, 5000, 15000) },
  { id: 'gpt-5.6-sol', short: rates(4000, 400, 5000, 20000), long: rates(8000, 800, 10000, 30000) },
  { id: 'gpt-5.6-terra', short: rates(2000, 200, 2500, 12000), long: rates(4000, 400, 5000, 18000) },
  { id: 'gpt-5.6-luna', short: rates(200, 20, 250, 1200), long: rates(400, 40, 500, 1800) },
  { id: 'gpt-5.5', short: rates(5000, 500, null, 30000), long: rates(10000, 1000, null, 45000) },
  { id: 'gpt-5.5-pro', short: rates(30000, null, null, 180000), long: rates(60000, null, null, 270000) },
  { id: 'gpt-5.4', short: rates(2500, 250, null, 15000), long: rates(5000, 500, null, 22500) },
  { id: 'gpt-5.4-pro', short: rates(30000, null, null, 180000), long: rates(60000, null, null, 270000) },
].map(row => ({ ...row, default: row.id === 'gpt-6.1-sol', retired: false, priceTableId, perTokens })).concat([
  // Keep the original tariff for reservations made before the registry upgrade.
  { id: 'gpt-5-nano', short: rates(50, null, null, 400), long: rates(50, null, null, 400) },
  { id: 'gpt-5-mini', short: rates(250, null, null, 2000), long: rates(250, null, null, 2000) },
].map(row => ({ ...row, default: false, retired: true, priceTableId: 'openai-2026-10-02-eur95', perTokens })));
/**
 * Keep retired tariffs available for older receipts while excluding their models from new
 * choices.
 */
export function isActiveModel(modelId: string) {
  return models.some(model => model.id === modelId && !model.retired);
}
/** Use the whole input to choose the tier and reject a different saved tariff. */
function priceFor(model: string, inputTokens: number, tariffId?: string) {
  const modelPrice = models.find(row => row.id === model);
  if (!modelPrice) throw new Error('Unknown model');
  if (tariffId !== undefined && tariffId !== modelPrice.priceTableId) throw new Error('Unknown model tariff');
  return inputTokens <= shortContextTokens ? modelPrice.short : modelPrice.long;
}
/**
 * Round a non-negative charge up for display and reject totals that JavaScript cannot represent
 * safely.
 */
export function roundedCents(numerator: bigint): number {
  const cents = Number((numerator + BigInt(perTokens) - 1n) / BigInt(perTokens));
  if (!Number.isSafeInteger(cents)) throw new Error('Cost overflow');
  return cents;
}
/**
 * Price each token category once using integer arithmetic so fractions of a cent survive
 * aggregation.
 */
function costUnits(model: string, inputTokens: number, outputTokens: number, cachedInputTokens = 0, cacheWriteTokens = 0, tariffId?: string): bigint {
  if (![inputTokens, outputTokens, cachedInputTokens, cacheWriteTokens].every(n => Number.isSafeInteger(n) && n >= 0) ||
      cachedInputTokens + cacheWriteTokens > inputTokens) throw new Error('Invalid usage');
  const price = priceFor(model, inputTokens, tariffId);
  if ((cachedInputTokens && price.cachedInputCents === null) || (cacheWriteTokens && price.cacheWriteCents === null)) throw new Error('Unsupported cache usage');
  return BigInt(inputTokens - cachedInputTokens - cacheWriteTokens) * BigInt(price.inputCents) +
    BigInt(cachedInputTokens) * BigInt(price.cachedInputCents ?? 0) + BigInt(cacheWriteTokens) * BigInt(price.cacheWriteCents ?? 0) +
    BigInt(outputTokens) * BigInt(price.outputCents);
}
/** Express the price of a usage report in the whole cents required by its receipt. */
export function costCents(...usage: Parameters<typeof costUnits>): number {
  return roundedCents(costUnits(...usage));
}

/** Divide the accumulated charge by this many units to obtain whole euro cents. */
const unitsPerCent = BigInt(perTokens);

export { costUnits, unitsPerCent };
