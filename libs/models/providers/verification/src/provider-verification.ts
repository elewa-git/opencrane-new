/** @file Run a provider check once and account for its cost, even when the result is unknown. */
import type { z } from 'zod';

import { AppendStatus } from '@opencrane/event-store-receipts';
import { SettlementOutcome } from '@opencrane/events-budgets/settlements';
import { DecisionEventType, DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import { EffectEventType } from '@opencrane/events-effects';
import { EffectReason, ObservationOutcome } from '@opencrane/events-effects/values';
import { sha256HexOfJson } from '@opencrane/events-digest';
import {
  ProviderCheckOutcome,
  ProviderEventType,
} from '@opencrane/events-models-providers/choices';
import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import { providerDispatchedSchema } from '@opencrane/events-models-providers';
import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  providerModelListSchema, providerResponseSchema,
} from '@opencrane/protocol-models-verification/reply';
import {
  providerCheckTimeoutMs,
  verificationAgentId,
} from '@opencrane/protocol-models-verification';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { costCents, priceTableId } from '@opencrane/models-pricing';
import { data as eventData } from '@opencrane/events-envelope/fields';

import type { BudgetActor } from '@opencrane/budgets-actor';
import { AnswerField } from '@opencrane/models-requests/values';
import { BudgetRefused } from '@opencrane/budgets-root/refusal';
import {
  appendProvider,
  ProviderConflict,
  ProviderRefused,
} from '@opencrane/models-providers-registry';
import type {
  ApprovedCheck,
  AttemptOutcome,
  CheckResult,
  FailureOutcome,
  PaidOutcome,
  PricedCheck,
  ProviderCommand,
  UnsentOutcome,
  Verification,
} from './provider-verification.types.ts';
import type { ProviderVerificationOptions } from './provider-routes.types.ts';
import {
  checkRevision,
  requestProviderVerification,
  requestedData,
} from './provider-check-request.procedure.ts';

type ProviderAnswer = z.infer<typeof providerResponseSchema>;

const retryMarginMs = 5_000;
const resultAppendAttempts = 3;
/** Explain what the permission covers when replaying the saved decision. */
const DecisionReason = {
  /** Allow only the administrator's fixed provider test. */
  ProviderVerification: 'provider_verification',
} as const;
const verificationFailure = 'Result append conflicted';

/** Keep the result on its original revision even if settings or permissions have changed. */
async function recordResult(actor: BudgetActor, binding: Binding, memberId: string,
  input: Verification, result: CheckResult)
{
  const { outcome, reservationId, settledCents } = result;
  const payload = { ...requestedData(input, memberId), outcome, reservationId, settledCents };
  for (let retry = 0; retry < resultAppendAttempts; retry++) {
    const rows = await history(actor.store, `provider-${input.providerId}`, binding.silo);
    try {
      return await appendProvider(actor.store, binding.silo, input.providerId, memberId,
        `internal:provider:${input.commandId}:result`, ProviderEventType.VerificationRecorded,
        payload, rows.at(-1)?.sequence ?? 0, skipAuthorityForAdmittedAttempt);
    } catch (error) {
      if (!(error instanceof ProviderConflict)) {
        throw error;
      }
    }
  }
  throw new ProviderConflict(verificationFailure);
}

/** Send each new check once and recover interrupted attempts without repeating a paid call. */
export async function runProviderVerification(actor: BudgetActor, binding: Binding,
  command: ProviderCommand, authorization: string, options: ProviderVerificationOptions)
{
  const { memberId, raw } = command;
  const requested = await requestProviderVerification(actor.store, binding, memberId, raw);
  const { input, receipt } = requested;
  if (input.action === CheckAction.Skip) {
    return receipt;
  }
  if (!requested.created) {
    await finishUndispatchedVerification(actor, binding, memberId, input, receipt.changeId);
    return receipt;
  }
  let reservationId: string | undefined;
  try {
    if (input.action === CheckAction.Test) {
      const reservation = await beginProviderTest(actor, binding, command, input, receipt.changeId);
      reservationId = reservation.reservationId;
      await recordVerificationDecision(actor, binding.silo, receipt.changeId,
        reservationId, reservation.contextDigest);
    }
  } catch (error) {
    if (error instanceof BudgetRefused) {
      const refusal = { outcome: ProviderCheckOutcome.BudgetRefused };
      await recordResult(actor, binding, memberId, input, refusal);
      return receipt;
    }
    // No request reached the gateway. Close any call record before returning the refusal.
    let settledCents: number | undefined;
    if (reservationId) {
      await actor.releaseUndispatched(reservationId);
      settledCents = 0;
    }
    const result = { outcome: ProviderCheckOutcome.Unknown, reservationId, settledCents };
    await recordResult(actor, binding, memberId, input, result);
    throw error;
  }
  const check = { memberId, input, authorization, reservationId };
  const observed = await callProviderGateway(actor, binding, check, options);
  const result = { ...observed, reservationId };
  await recordResult(actor, binding, memberId, input, result);
  return receipt;
}

/** Report a budget refusal only when a saved stop matches a call proven unsent. */
function undispatchedOutcome(actor: BudgetActor,
  reservation?: BudgetActor['state']['reservations'][number]): UnsentOutcome
{
  if (reservation?.dispatchGate !== 1 || reservation.outcome !== SettlementOutcome.NotDispatched) {
    return ProviderCheckOutcome.Unknown;
  }
  const call = reservation.call;
  for (const work of actor.state.stoppedWork) {
    if (work.conversationId === call.conversationId && work.turnId === call.turnId) {
      return ProviderCheckOutcome.BudgetRefused;
    }
  }
  return ProviderCheckOutcome.Unknown;
}

/** Close timed-out attempts on the provider stream to prevent a late dispatch. */
async function finishUndispatchedVerification(actor: BudgetActor, binding: Binding,
  memberId: string, input: Verification, requestedEventId: string)
{
  /** Look up the original call even when the retry carries no permit. */
  function matchesReservation(reservation: (typeof actor.state.reservations)[number])
  {
    return reservation.call.requestId === requestedEventId;
  }
  const reservation = actor.state.reservations.find(matchesReservation);
  const payload = {
    ...requestedData(input, memberId), outcome: undispatchedOutcome(actor, reservation),
    reservationId: reservation?.id, settledCents: reservation?.settledCents,
  };
  /** Ignore checks by other commands on this same provider. */
  function matchesAttempt(row: StoredEvent)
  {
    return eventData(row.event)['attemptId'] === input.commandId;
  }
  /** Leave dispatched attempts to the original caller for settlement. */
  function isDispatch(row: StoredEvent)
  {
    return row.event.type === ProviderEventType.VerificationDispatched;
  }
  /** Avoid recording a second result when another retry finishes first. */
  function isResult(row: StoredEvent)
  {
    return row.event.type === ProviderEventType.VerificationRecorded;
  }
  /** Find the start time when the original check never reached budget admission. */
  function isRequest(row: StoredEvent)
  {
    return row.event.id === requestedEventId;
  }
  for (let retry = 0; retry < resultAppendAttempts; retry++) {
    const rows = await history(actor.store, `provider-${input.providerId}`, binding.silo);
    const request = rows.find(isRequest);
    const startedAt = reservation?.time ?? request?.event.time;
    if (!startedAt) {
      return;
    }
    const now = actor.now();
    const elapsedMs = now.getTime() - Date.parse(startedAt);
    // Leave time for the first check to finish before a retry closes its attempt.
    if (elapsedMs <= providerCheckTimeoutMs + retryMarginMs) {
      return;
    }
    const attempt = rows.filter(matchesAttempt);
    if (attempt.some(isDispatch)) {
      return;
    }
    if (!attempt.some(isResult)) {
      try {
        // Finish on the same provider stream as dispatch, so only one can be saved.
        // Prevent gateway admission from releasing the key after the attempt finishes.
        await appendProvider(actor.store, binding.silo, input.providerId, memberId,
          `internal:provider:${input.commandId}:result`, ProviderEventType.VerificationRecorded,
          payload, rows.at(-1)?.sequence ?? 0, skipAuthorityForAdmittedAttempt);
      } catch (error) {
        if (error instanceof ProviderConflict) {
          continue;
        }
        throw error;
      }
    }
    return;
  }
  throw new ProviderConflict(verificationFailure);
}

/** Finishing an existing attempt grants no new access and must survive later revocation. */
function skipAuthorityForAdmittedAttempt()
{
  return Promise.resolve();
}

/** Record the paid test against the default payer before the gateway can dispatch it. */
async function beginProviderTest(actor: BudgetActor, binding: Binding,
  command: ProviderCommand, input: PricedCheck, requestedEventId: string)
{
  const { memberId, raw } = command;
  const current = await checkRevision(actor.store, binding, memberId, input);
  const payingGroupId = actor.state.defaultPayingGroupId;
  if (!payingGroupId) {
    throw new ProviderRefused('Paying group unavailable');
  }
  const contextDigest = sha256HexOfJson(raw);
  const call = { requestId: requestedEventId, model: input.model, priceTableId,
    computerId: `provider-${input.providerId}`, assistantId: verificationAgentId,
    requesterId: memberId, conversationId: `provider-${input.providerId}`,
    turnId: input.commandId, threadId: input.commandId, payingGroupId, contextDigest };
  const reservationId = await actor.beginCall(call, current.fresh);
  return { reservationId, contextDigest };
}

/** Require an audit event linking the paid test to its permit before sending. */
async function recordVerificationDecision(actor: BudgetActor, silo: string,
  requestedEventId: string, reservationId: string, contextDigest: string)
{
  const payload = {
    requestId: requestedEventId, route: DecisionRoute.Model, outcome: DecisionOutcome.Allow,
    reason: DecisionReason.ProviderVerification, contextDigest, permitId: reservationId,
  };
  const audit = envelope(silo, `decision-${requestedEventId}`, DecisionEventType.Recorded, payload,
    `${requestedEventId}:allow`);
  const command = { event: audit, expectedSequence: 0 };
  const result = await actor.store.append(command);
  if (result.status !== AppendStatus.Appended) {
    throw new Error('Verification audit unavailable');
  }
}

/** Recheck access before sending and settle paid usage separately from reachability. */
async function callProviderGateway(actor: BudgetActor, binding: Binding,
  check: ApprovedCheck, options: ProviderVerificationOptions,
): Promise<{ outcome: AttemptOutcome; settledCents?: number }>
{
  const { memberId, input, authorization, reservationId } = check;
  let response: Response;
  let answer: ProviderAnswer | undefined;
  try {
    const current = await checkRevision(actor.store, binding, memberId, input);
    await current.fresh();
    const signed = JSON.stringify(input);
    const bytes = Buffer.from(signed);
    const command = bytes.toString('base64url');
    if (input.action === CheckAction.Test)
    {
      if (!reservationId)
        throw new ProviderRefused();
      response = await options.sendProviderTest(
        options.gatewayUrl, input.model, authorization, command, reservationId,
      );
    }
    else
    {
      const headers = {
        'x-provider-token': authorization,
        'x-provider-command': command,
        'content-type': 'application/json',
      };
      // A reachability check can read the model list, but cannot send a model request.
      const signal = AbortSignal.timeout(providerCheckTimeoutMs);
      const request: RequestInit = { method: 'GET', headers, redirect: 'manual', signal };
      const url = `${options.gatewayUrl}/providers/${current.state.provider}/reachability`;
      response = await fetch(url, request);
    }
    if (!response.ok) {
      return gatewayFailure(actor, binding.silo, input, reservationId, response.status);
    }
    if (input.action === CheckAction.Reachability)
    {
      const list = providerModelListSchema.safeParse(await response.json());
      const outcome = list.success ? ProviderCheckOutcome.Pass : ProviderCheckOutcome.Unknown;
      return { outcome };
    }
    const result = providerResponseSchema.safeParse(await response.json());
    if (result.success)
      answer = result.data;
  } catch {
    return gatewayFailure(actor, binding.silo, input, reservationId);
  }
  if (!reservationId || input.action !== CheckAction.Test) {
    throw new ProviderRefused();
  }
  // Keep settlement outside the transport error handler. A failed write cannot undo a call.
  return settleProviderResponse(actor, binding.silo, input.model, reservationId, answer);
}

/** Use dispatch evidence to distinguish an unsent test from a call with unknown cost. */
async function gatewayFailure(actor: BudgetActor, silo: string, input: Verification,
  reservationId?: string, responseStatus?: number
): Promise<{ outcome: FailureOutcome; settledCents?: number }>
{
  const rows = await history(actor.store, `provider-${input.providerId}`, silo);
  /** Require dispatch evidence for this exact check before attributing a provider refusal. */
  function dispatchedAttempt(row: (typeof rows)[number])
  {
    if (row.event.type !== ProviderEventType.VerificationDispatched) {
      return false;
    }
    return providerDispatchedSchema.parse(row.event.data).attemptId ===
      input.commandId;
  }
  const dispatched = rows.some(dispatchedAttempt);
  /** Check for gateway admission even when its provider event has yet to be saved. */
  function admittedReservation(dispatch: (typeof actor.state.dispatches)[number])
  {
    return reservationId !== undefined && dispatch.reservationId === reservationId;
  }
  const admitted = actor.state.dispatches.some(admittedReservation);
  const keyRejected = responseStatus === 401 || responseStatus === 403;
  const definiteRejection = keyRejected || responseStatus === 429;
  if (reservationId) {
    /** Find the dispatch rules in force when the call was admitted. */
    function matchesReservation(reservation: (typeof actor.state.reservations)[number])
    {
      return reservation.id === reservationId;
    }
    const reservation = actor.state.reservations.find(matchesReservation);
    if (!dispatched && !admitted && reservation?.dispatchGate === 1) {
      // Only a required final admission can prove that no request went upstream.
      await actor.releaseUndispatched(reservationId);
      return { outcome: undispatchedOutcome(actor, reservation), settledCents: 0 };
    }
    if (dispatched && definiteRejection) {
      await actor.effect(reservationId, undefined, ObservationOutcome.Error);
      await settleRecordedProviderEffect(actor, silo, reservationId);
      return { outcome: ProviderCheckOutcome.Fail, settledCents: 0 };
    }
    // Admission may finish after the gateway gives up, so a stored dispatch alone
    // cannot distinguish a gateway outage from an upstream call with unknown cost.
    await actor.uncertain(reservationId, EffectReason.TransportFailure);
  }
  if (dispatched && keyRejected && input.action === CheckAction.Reachability) {
    return { outcome: ProviderCheckOutcome.Fail };
  }
  return { outcome: ProviderCheckOutcome.Unknown };
}

/** Charge reported usage even if the provider failed to return a usable answer. */
async function settleProviderResponse(actor: BudgetActor, silo: string, model: string,
  reservationId: string, reply: ProviderAnswer | undefined): Promise<{
    outcome: PaidOutcome; settledCents?: number;
  }>
{
  if (!reply) {
    await actor.uncertain(reservationId, EffectReason.MissingUsage);
    return { outcome: ProviderCheckOutcome.Unknown };
  }
  const answer = reply;
  /** Ignore whitespace and metadata when testing for visible model output. */
  function hasText(content: NonNullable<(typeof answer.output)[number]['content']>[number])
  {
    return content.type === AnswerField.Text && Boolean(content.text?.trim());
  }
  /** A completed response needs a message with readable text to pass verification. */
  function isAnswer(item: (typeof answer.output)[number])
  {
    return item.type === AnswerField.Message && Boolean(item.content?.some(hasText));
  }
  const answered = answer.status === AnswerField.Completed && answer.output.some(isAnswer);
  const usage = { inputTokens: answer.usage.input_tokens,
    outputTokens: answer.usage.output_tokens,
    cachedInputTokens: answer.usage.input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: answer.usage.input_tokens_details?.cache_write_tokens ?? 0 };
  await actor.effect(reservationId, usage);
  await settleRecordedProviderEffect(actor, silo, reservationId);
  const settledCents = costCents(model, usage.inputTokens, usage.outputTokens,
    usage.cachedInputTokens, usage.cacheWriteTokens);
  const outcome = answered ? ProviderCheckOutcome.Pass : ProviderCheckOutcome.Fail;
  return { outcome, settledCents };
}

/** Tie settlement to a stored usage receipt so retries can identify the same charge. */
async function settleRecordedProviderEffect(actor: BudgetActor, silo: string,
  reservationId: string)
{
  const rows = await history(actor.store, `effect-${reservationId}`, silo);
  const observed = rows.at(-1);
  if (!observed || observed.event.type !== EffectEventType.Observed) {
    throw new Error('Usage unavailable');
  }
  await actor.settleRecorded(reservationId, observed.event.id);
}
