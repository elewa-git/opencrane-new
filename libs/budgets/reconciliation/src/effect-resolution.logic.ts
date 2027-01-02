/** @file Check a decision about an uncertain charge and read back the receipt saved for it. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { effectResolvedDataSchema, EffectEventType } from '@opencrane/events-effects';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { losslessJson } from '@opencrane/events-json';
import { JsonKind, type JsonValue } from '@opencrane/events-json/types';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { EffectEvidenceKind, EffectResolution } from '@opencrane/events-effects/values';

const id = recordIdSchema;
const wholeNumber = z.int();
const count = wholeNumber.nonnegative();

/**
 * Require the decision, its evidence and the position the administrator last saw. A decision based
 * on older evidence is refused as a conflict.
 */
const resolutionCommandSchema = z.strictObject({ commandId: id, expectedSequence: count,
  outcome: z.enum(EffectResolution), settledCents: count,
  evidence: effectResolvedDataSchema.shape.evidence });

const resolutionReceiptSchema = z.object({
  changeRef: id, eventId: id, position: z.int().positive(), time: z.iso.datetime(),
  resolvedBy: id, outcome: z.enum(['settled', 'released']), settledCents: z.int().nonnegative(),
}).strict();

/** Return a saved resolution only when one trusted record identifies the change. */
export function savedResolutionReceipt(rows: StoredEvent[], silo: string, permitId: string,
  changeRef: string)
{
  /** Find the record for this command before checking its operator and outcome. */
  function matchesChange(row: StoredEvent)
  {
    return row.event.commandId === changeRef;
  }
  const matches = rows.filter(matchesChange);
  if (!matches.length)
    return undefined;
  // Refuse ambiguous or untrusted records instead of confirming another caller's result.
  const saved = matches[0]!;
  const event = saved.event;
  if (matches.length !== 1 || event.type !== EffectEventType.Resolved ||
      event.silo !== silo || event.subject !== `effect-${permitId}` ||
      event.source !== EventSource.Server || event.principal?.kind !== PrincipalKind.Human) {
    throw new Error('Invalid resolution receipt');
  }
  const data = effectResolvedDataSchema.parse(event.data);
  if (data.permitId !== permitId || data.reservationId !== permitId ||
      data.resolvedBy !== event.principal.id) {
    throw new Error('Invalid resolution receipt');
  }
  const receipt = { changeRef, eventId: event.id, position: saved.sequence, time: event.time,
    resolvedBy: data.resolvedBy, outcome: data.outcome, settledCents: data.settledCents };
  return resolutionReceiptSchema.parse(receipt);
}

/** Identify the original resolution without relying on an amount that may recur. */
export function originalResolutionReceipt(rows: StoredEvent[], silo: string, permitId: string)
{
  /** Select resolution records from the evidence for this permit. */
  function isResolution(row: StoredEvent)
  {
    return row.event.type === EffectEventType.Resolved;
  }
  const resolutions = rows.filter(isResolution);
  if (resolutions.length === 0)
    return null;
  // Require one saved resolution; a later equal amount cannot identify the original operator.
  if (resolutions.length !== 1)
    throw new Error('Invalid resolution receipt');
  const changeRef = id.parse(resolutions[0]!.event.commandId);
  return savedResolutionReceipt(rows, silo, permitId, changeRef);
}

/** Require the evidence to support either a zero release or the exact charge. */
export function sufficient(payload: z.infer<typeof effectResolvedDataSchema>)
{
  type Evidence = typeof payload.evidence[number];
  /** Accept only a record that the call was never sent. */
  function showsNotSent(evidence: Evidence)
  {
    return evidence.kind === EffectEvidenceKind.DispatchRecord;
  }
  /** Accept only a provider receipt for exactly the settled amount. */
  function showsExactCharge(evidence: Evidence)
  {
    return evidence.kind === EffectEvidenceKind.ProviderReceipt && evidence.amountCents === payload.settledCents;
  }
  if (payload.outcome === EffectResolution.Released)
    return payload.settledCents === 0 && payload.evidence.every(showsNotSent);
  return payload.evidence.every(showsExactCharge);
}

/** Check the original number text before a proposed resolution is parsed. */
function checkedNumbers(raw: string): string
{
  try {
    const value = losslessJson(raw);
    if (!integerNumbers(value))
      throw new Error('Integer required');
    return value.canonical;
  } catch { throw new Error('Invalid resolution JSON'); }
}

/** Accept a complete resolution, either as the original request text or as decoded JSON. */
export function resolutionCommand(raw: z.core.util.JSONType)
{
  if (typeof raw !== 'string')
    return resolutionCommandSchema.parse(raw);
  return resolutionCommandSchema.parse(JSON.parse(checkedNumbers(raw)));
}

/** Reject fractional or unsafe numbers even inside nested evidence. */
function integerNumbers(node: JsonValue): boolean
{
  if (node.kind === JsonKind.Number)
  {
    const integer = /^(?:0|[1-9]\d*)$/u.test(node.canonical);
    return integer && Number.isSafeInteger(Number(node.canonical));
  }
  if (node.value instanceof Map)
  {
    const fields = [...node.value.values()];
    return fields.every(integerNumbers);
  }
  if (Array.isArray(node.value))
    return node.value.every(integerNumbers);
  return true;
}
