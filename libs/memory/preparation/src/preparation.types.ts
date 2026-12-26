/** @file Limit the gateway to looking up a saved night and checking its outcome. */
import type { PreparationOutcome } from './request.ts';

/** Use the existing Memory receipt without exposing any facts in the HTTP response. */
interface PreparationReceipt
{
  /** Only an unconfirmed result requires redelivery. */
  outcome: typeof PreparationOutcome[keyof typeof PreparationOutcome];
}

/** Recheck the writer lease, authority and saved night before recording any allowance. */
export type PrepareNight = (scopeId: string, nightId: string) => Promise<PreparationReceipt>;
