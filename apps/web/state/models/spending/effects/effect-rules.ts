/** @file Prepare spending decisions and check the evidence an administrator enters. */

import { EffectReason, EffectState } from '@opencrane/protocol-models-spending/values';
import { isRecordId } from '@opencrane/protocol-record-ids';
import type { EffectDetail, EffectStatus } from '@opencrane/protocol-models-effects/types';
import { money } from '../../spending-money';
import {
  ResolutionViewState, type PendingResolution, type ResolutionCommand, type ResolutionView,
  type SentResolution,
} from '../spending.types';

/** Keep the command and its request together so the drawer can close during a save. */
export function pendingDecision(permitId: string, command: ResolutionCommand): PendingResolution
{
  return {
    permitId,
    expectedSequence: command.expectedSequence,
    command,
    inFlight: true,
    noticeShown: false,
    controller: new AbortController(),
    noticeMessage: '',
  };
}

/** Compare the submitted decision with current evidence before inviting the admin to try again. */
export function resolutionView(
  detail: EffectDetail,
  sent: SentResolution | undefined,
  checkedAt: string,
): ResolutionView
{
  if (detail.resolution && sent?.permitId === detail.permitId)
  {
    return matchingResolutionView(detail, sent.command);
  }
  if (detail.state === EffectState.Settled || detail.state === EffectState.Released)
  {
    return resolvedView(detail, checkedAt);
  }
  if (detail.state === EffectState.ResolutionPending)
  {
    return {
      state: ResolutionViewState.Pending, message: 'Recorded. Waiting for the budget to apply it.',
      clearSentCommand: false,
    };
  }
  if (sent?.permitId === detail.permitId)
  {
    return notRecordedView(detail, sent);
  }
  return {
    state: ResolutionViewState.Idle, message: `No new evidence (checked ${checkedAt}).`,
    clearSentCommand: false,
  };
}

/** Distinguish confirmation of this submission from another decision already saved for the call. */
function matchingResolutionView(
  detail: EffectDetail,
  command: ResolutionCommand,
): ResolutionView
{
  const resolution = detail.resolution;
  if (!resolution)
    throw new Error('Missing resolution');
  if (!resolutionMatches(resolution, command))
  {
    const outcome = resolutionWord(resolution.outcome);
    return {
      state: ResolutionViewState.Already,
      message: `This call was already resolved. ${outcome} `
        + `${money(resolution.settledCents)}. Your resolution was not applied.`,
      clearSentCommand: true,
    };
  }
  if (detail.state === EffectState.ResolutionPending)
  {
    return {
      state: ResolutionViewState.Pending,
      message: 'A resolution matching yours is recorded. Waiting for the budget to apply it.',
      clearSentCommand: true,
    };
  }
  if (detail.state === EffectState.Settled || detail.state === EffectState.Released)
  {
    const outcome = resolutionWord(detail.state);
    return {
      state: detail.state,
      message: `A resolution matching yours is recorded. ${outcome} `
        + `${money(resolution.settledCents)} for ${detail.permitId}.`,
      clearSentCommand: true,
    };
  }
  return {
    state: ResolutionViewState.Matching, message: 'A resolution matching yours is recorded. Waiting for the final charge.',
    clearSentCommand: true,
  };
}

/** Show the final reported cost with the call reference and the time it was checked. */
function resolvedView(detail: EffectDetail, checkedAt: string): ResolutionView
{
  const outcome = detail.state === EffectState.Settled ? EffectState.Settled : EffectState.Released;
  const amount = detail.settledCents ?? 0;
  const message = `${resolutionWord(outcome)} ${money(amount)} for ${detail.permitId}. `
    + `Checked ${checkedAt}.`;
  return { state: outcome, message, clearSentCommand: true };
}

/** Distinguish an unrecorded command from evidence that changed since submission. */
function notRecordedView(detail: EffectDetail, sent: SentResolution): ResolutionView
{
  if (detail.sequence === sent.expectedSequence)
  {
    return {
      state: ResolutionViewState.NotRecorded, message: 'Not recorded. Nothing changed.', clearSentCommand: true,
    };
  }
  return {
    state: ResolutionViewState.Changed,
    message: 'The evidence changed while you were reviewing. Refresh and review again.',
    clearSentCommand: true,
  };
}

/** Verify both the decision and its supporting evidence before confirming a match. */
function resolutionMatches(
  resolution: NonNullable<EffectDetail['resolution']>,
  command: ResolutionCommand,
): boolean
{
  return resolution.outcome === command.outcome
    && resolution.settledCents === command.settledCents
    && evidenceMatches(resolution.evidence, command.evidence);
}

// Compare named fields so harmless object key order changes do not change the receipt.
/** Require the saved evidence to contain the same entries in the submitted order. */
function evidenceMatches(
  recorded: NonNullable<EffectDetail['resolution']>['evidence'],
  command: ResolutionCommand['evidence'],
): boolean
{
  if (recorded.length !== command.length)
    return false;
  for (let index = 0; index < recorded.length; index += 1) {
    if (!evidenceEntryMatches(recorded[index]!, command[index]!))
      return false;
  }
  return true;
}

/** Compare the fields of an evidence entry independently of key order. */
function evidenceEntryMatches(
  recorded: Record<string, string | number | boolean>,
  command: Record<string, string | number | boolean>,
): boolean
{
  const recordedKeys = Object.keys(recorded);
  const commandKeys = Object.keys(command);
  if (recordedKeys.length !== commandKeys.length)
    return false;
  for (const key of recordedKeys) {
    if (recorded[key] !== command[key])
      return false;
  }
  return true;
}

/** Describe a released call in terms of whether the request reached the provider. */
export function resolutionWord(outcome: ResolutionCommand['outcome']): string
{
  if (outcome === EffectState.Settled)
    return 'Settled';
  return 'Not sent';
}

/** Flag uncertain calls only when there is a reason to investigate. */
export function needsReview(effect: EffectStatus): boolean
{
  return effect.state === EffectState.OutcomeUnknown
    && (effect.reasons.length > 0 || effect.conflict);
}

/** Separate a saved decision awaiting application from one still needing review. */
export function isRecordedNotApplied(effect: EffectStatus): boolean
{
  return effect.state === EffectState.ResolutionPending;
}

/** Count ordinary waits for usage separately from calls that need investigation. */
export function waitingForUsage(effect: EffectStatus): boolean
{
  return effect.state === EffectState.OutcomeUnknown
    && effect.reasons.length === 0 && !effect.conflict;
}

/** Collect distinct reported charges so duplicate reports do not imply a conflict. */
export function recordedAmounts(effect: EffectStatus): number[]
{
  const amounts = new Set<number>();
  for (const observation of effect.observations)
    amounts.add(observation.costCents);
  return Array.from(amounts);
}

/** Allow a decision only for an unresolved call with consistent evidence. */
export function canResolve(effect: EffectStatus): boolean
{
  return needsReview(effect) && !effect.conflict && effect.resolution === null
    && recordedAmounts(effect).length <= 1;
}

/** Prevent a call from being marked unsent when any observation records a cost. */
export function canRelease(effect: EffectStatus): boolean
{
  if (!canResolve(effect))
    return false;
  return effect.observations.every(hasNoCost);
}

/** Require an explicit zero in each report used to support release. */
function hasNoCost(observation: EffectStatus['observations'][number]): boolean
{
  return observation.costCents === 0;
}

/** Reject fractional, negative and unsafe integer amounts before building a spending command. */
export function parseCents(text: string): number | undefined
{
  const value = text.trim();
  if (!/^(0|[1-9]\d*)$/u.test(value))
    return undefined;
  const cents = Number(value);
  if (!Number.isSafeInteger(cents))
    return undefined;
  return cents;
}

/** Check that the evidence reference follows the record identifier rules. */
export function validReference(text: string): boolean
{
  return isRecordId(text.trim());
}

/** Produce a consistent lowercase SHA-256 fingerprint only for valid hexadecimal input. */
export function normaliseDigest(text: string): string | undefined
{
  const trimmed = text.trim();
  const digest = trimmed.toLowerCase();
  if (!/^[0-9a-f]{64}$/u.test(digest))
    return undefined;
  return digest;
}

/** Show the event date and time in the same time zone as the spending record. */
export function utcDateTime(value: string): string
{
  const date = new Date(value);
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    timeZone: 'UTC', hourCycle: 'h23',
  }).format(date) + ' UTC';
}

/** Label refresh times in UTC so they can be compared across administrators. */
export function utcClockTime(value: Date | string): string
{
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hourCycle: 'h23',
  }).format(date) + ' UTC';
}

/** Calculate the next reset from the start of the following UTC month. */
export function monthPeriod(value: string): string
{
  const date = new Date(value);
  const month = new Intl.DateTimeFormat('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(date);
  const nextMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  const reset = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).format(nextMonth);
  return `${month} · resets ${reset}, 00:00 UTC`;
}

/** Explain each review reason in terms of the missing or disputed evidence. */
function reasonLabel(reason: EffectStatus['reasons'][number]): string
{
  const labels: Record<EffectStatus['reasons'][number], string> = {
    [EffectReason.SettleTimeout]: '? Final usage not received',
    [EffectReason.ComputerLost]: '? Computer lost',
    [EffectReason.UnknownTariff]: '? No price for this model revision',
    [EffectReason.MissingUsage]: '? Usage record missing',
    [EffectReason.TransportFailure]: '? Reply lost in transit',
  };
  return labels[reason];
}

/** Include conflicting evidence even when the call has no other reason for review. */
export function reasons(effect: EffectStatus): string[]
{
  const labels: string[] = [];
  for (const reason of effect.reasons)
    labels.push(reasonLabel(reason));
  if (effect.conflict)
    labels.push('⚠ Conflicting evidence');
  if (labels.length === 0)
    labels.push('✓ No issues reported');
  return labels;
}
