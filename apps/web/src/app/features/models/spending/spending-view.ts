import { recordIdPattern } from '@opencrane/protocol';
import type { BudgetEditorLoadState } from '../../../../../state/models/spending/budget-limit.types';
import type { EffectStatus } from '@opencrane/protocol';
import type { ReadResult } from '../../../../../state/models/spending/spending-reads';

/** Identify the original command so an admin can check a lost reply without resubmitting. */
export function lostReplyMessage(permitId: string, commandId: string): string {
  return `We couldn't tell whether the resolution for ${permitId} was recorded. Check its status before sending again. Command reference: ${commandId}.`;
}

/** Choose the editor state from the latest read, keeping unavailability visible. */
export function readStateFor<T>(result: ReadResult<T>): BudgetEditorLoadState {
  if (result.state === 'ready') return 'ready';
  if (result.state === 'unavailable') return 'unavailable';
  return 'failed';
}

/** Ignore a reply after cancellation or a change of access. */
export function staleRead(
  generation: number, currentGeneration: number, controller: AbortController,
): boolean {
  return controller.signal.aborted || generation !== currentGeneration;
}

/** Accept a linked call only when its reference has the expected record format. */
export function linkedEffectId(): string | null {
  const effect = new URLSearchParams(globalThis.location.search).get('effect');
  if (!effect || !recordIdPattern.test(effect)) return null;
  return effect;
}

/** Combine the two read states without hiding a failure behind a successful response. */
export function spendingPageStatus(
  budgetState: BudgetEditorLoadState,
  effectsState: BudgetEditorLoadState,
): string {
  if (budgetState === 'loading' || effectsState === 'loading') {
    return 'Loading spending…';
  }
  if (budgetState === 'failed' || budgetState === 'unavailable'
    || effectsState === 'failed' || effectsState === 'unavailable') {
    return 'Some spending information could not be loaded. Check the sections below.';
  }
  return 'Spending loaded';
}

/** Include unresolved problems and decisions awaiting application in the review list. */
export function heldEffects(effects: EffectStatus[]): EffectStatus[] {
  const held: EffectStatus[] = [];
  for (const effect of effects) {
    const needsReview = effect.state === 'outcome_unknown'
      && (effect.reasons.length > 0 || effect.conflict);
    const resolutionIsWaiting = effect.state === 'resolution_pending';
    if (needsReview || resolutionIsWaiting) held.push(effect);
  }
  return held;
}

/** Count calls awaiting ordinary usage reports separately from disputed calls. */
export function waitingCount(effects: EffectStatus[]): number {
  let count = 0;
  for (const effect of effects) {
    const waitsForUsage = effect.state === 'outcome_unknown'
      && effect.reasons.length === 0 && !effect.conflict;
    if (waitsForUsage) count += 1;
  }
  return count;
}

/** Find the selected summary while its detailed evidence is loading. */
export function findEffect(
  effects: EffectStatus[], permitId: string,
): EffectStatus | undefined {
  for (const effect of effects) {
    if (effect.permitId === permitId) return effect;
  }
  return undefined;
}

/** Give the admin a reference for a decision that is still being sent. */
export function sendingResolutionMessage(commandId: string): string {
  return `A resolution for this call is still being sent. Its reference is ${commandId}.`;
}
