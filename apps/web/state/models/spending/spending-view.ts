/** @file Explain spending status and recognise links to a specific effect. */

import { isRecordId } from '@opencrane/protocol-record-ids';
import { isRecordedNotApplied, needsReview, waitingForUsage } from './effects/effect-rules';
import type { BudgetEditorLoadState } from './limits/budget-limit.types';
import type { EffectStatus } from '@opencrane/protocol-models-effects/types';
import {
  ReadStatus, SpendingReadState, type ReadResult, type PendingResolution, type PendingNotice,
} from './spending.types';

/** The page announces a complete read without displaying an extra status line. */
export const spendingLoaded = 'Spending loaded';

/** Identify the original command so an admin can check a lost reply without resubmitting. */
export function lostReplyMessage(permitId: string, commandId: string): string
{
  return `We couldn't tell whether the resolution for ${permitId} was recorded. Check its status before sending again. Command reference: ${commandId}.`;
}

/** Choose the editor state from the latest read, keeping unavailability visible. */
export function readStateFor<T>(result: ReadResult<T>): BudgetEditorLoadState
{
  if (result.state === ReadStatus.Ready)
    return SpendingReadState.Ready;
  if (result.state === ReadStatus.Unavailable)
    return SpendingReadState.Unavailable;
  return SpendingReadState.Failed;
}

/** Ignore a reply after cancellation or a change of access. */
export function staleRead(
  generation: number, currentGeneration: number, controller: AbortController,
): boolean
{
  return controller.signal.aborted || generation !== currentGeneration;
}

/** Accept a linked call only when its reference has the expected record format. */
export function linkedEffectId(): string | null
{
  const effect = new URLSearchParams(globalThis.location.search).get('effect');
  if (!effect || !isRecordId(effect))
    return null;
  return effect;
}

/** Combine the two read states without hiding a failure behind a successful response. */
export function spendingPageStatus(
  budgetState: BudgetEditorLoadState,
  effectsState: BudgetEditorLoadState,
): string
{
  if (budgetState === SpendingReadState.Loading || effectsState === SpendingReadState.Loading)
  {
    return 'Loading spending…';
  }
  if (budgetState === SpendingReadState.Failed || budgetState === SpendingReadState.Unavailable
    || effectsState === SpendingReadState.Failed || effectsState === SpendingReadState.Unavailable) {
    return 'Some spending information could not be loaded. Check the sections below.';
  }
  return spendingLoaded;
}

/** Include unresolved problems and decisions awaiting application in the review list. */
export function heldEffects(effects: EffectStatus[]): EffectStatus[]
{
  const held: EffectStatus[] = [];
  for (const effect of effects)
  {
    if (needsReview(effect) || isRecordedNotApplied(effect))
      held.push(effect);
  }
  return held;
}

/** Count calls awaiting ordinary usage reports separately from disputed calls. */
export function waitingCount(effects: EffectStatus[]): number
{
  let count = 0;
  for (const effect of effects)
  {
    if (waitingForUsage(effect))
      count += 1;
  }
  return count;
}

/** Find the selected summary while its detailed evidence is loading. */
export function findEffect(
  effects: EffectStatus[], permitId: string,
): EffectStatus | undefined
{
  for (const effect of effects) {
    if (effect.permitId === permitId)
      return effect;
  }
  return undefined;
}

/** Give the admin a reference for a decision that is still being sent. */
export function sendingResolutionMessage(commandId: string): string
{
  return `A resolution for this call is still being sent. Its reference is ${commandId}.`;
}

/** Offer only visible reminders, in the order their decisions were submitted. */
export function visibleReminders(decisions: Iterable<PendingResolution>): PendingNotice[]
{
  /** Only a decision without its own drawer needs a page reminder. */
  function visible(pending: PendingResolution)
  {
    return pending.noticeShown;
  }
  /** Keep the submitted evidence and live request controller inside this visit. */
  function reminder(pending: PendingResolution): PendingNotice
  {
    return { permitId: pending.permitId, noticeMessage: pending.noticeMessage };
  }
  const pending = Array.from(decisions);
  const shown = pending.filter(visible);
  return shown.map(reminder);
}
