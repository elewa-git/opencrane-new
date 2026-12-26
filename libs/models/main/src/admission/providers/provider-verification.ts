import { sha256Hex, sha256HexOfJson } from '@opencrane/events/digest';
import { providerDispatchedSchema } from '@opencrane/events-models-providers';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { verifyCommand } from '@opencrane/auth/command-capability';
import type { JSONWebKeySet } from 'jose';
import { BudgetActor } from '../../budgets/actor.ts';
import { BudgetRefused } from '../../budgets/budget-refusal.ts';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { appendProvider, providerAuthority, providerHistory, providerReceipt,
  ProviderConflict, ProviderRefused, ProviderUnpriced, providerPermission } from '../../selection/providers/providers.ts';
import { costCents, isActiveModel, priceTableId } from '@opencrane/models-pricing';
import { data as eventData } from '@opencrane/events-envelope/fields';
import type { ProviderSecrets } from '@opencrane/secrets/provider-secrets';

const providerContentSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
});
const providerOutputSchema = z.object({
  type: z.string(),
  content: z.array(providerContentSchema).optional(),
});
const providerTokenDetailsSchema = z.object({
  cached_tokens: z.int().nonnegative().optional(),
  cache_write_tokens: z.int().nonnegative().optional(),
});
const providerUsageSchema = z.object({
  input_tokens: z.int().nonnegative(),
  output_tokens: z.int().nonnegative(),
  input_tokens_details: providerTokenDetailsSchema.optional(),
});
const providerResponseSchema = z.object({
  status: z.string(),
  output: z.array(providerOutputSchema),
  usage: providerUsageSchema,
});
const providerModelListSchema = z.object({
  data: z.array(z.object({ id: z.string().min(1) })),
});
const id = recordIdSchema;
const modelId = providerModelIdSchema;
const common = { providerId: id, commandId: id, expectedRevision: z.int().positive() };
export const providerVerificationSchema = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.enum(['reachability', 'skip']) }).strict(),
  z.object({ ...common, action: z.literal('test'), model: modelId,
    priceTableId: id, consent: z.literal(true) }).strict(),
]);
type Verification = z.infer<typeof providerVerificationSchema>;
const GATEWAY_TIMEOUT_MS = 15_000;
const RETRY_MARGIN_MS = 5_000;
export interface ProviderVerificationOptions {
  secrets: ProviderSecrets;
  gatewayUrl: string;
}
/** Use one small, fixed prompt so the gateway can reject a changed test request. */
function testBody(model: string) {
  return { model, input: 'Reply with OK.', max_output_tokens: 16, stream: false,
    store: false, service_tier: 'default' };
}
/** Bind a retry to the original member, provider revision and verification action. */
function requestedData(input: Verification, memberId: string) {
  const base = { providerId: input.providerId, revision: input.expectedRevision,
    changedBy: memberId, attemptId: input.commandId,
    kind: input.action === 'reachability' ? 'reachability' as const : 'model' as const };
  if (input.action === 'test') {
    return { ...base, model: input.model };
  }
  return base;
}
/** Reject a test if permission, provider credentials or the selected tariff have changed. */
async function checkRevision(store: EventStore, binding: Binding,
  memberId: string, input: Verification) {
  const fresh = await providerAuthority(store, binding, memberId);
  fresh.include(`provider-${input.providerId}`);
  const current = await providerHistory(store, binding.silo, input.providerId, fresh.deadline);
  if (!current.state?.secretRef || current.state.retired ||
    current.state.revision !== input.expectedRevision) {
    throw new ProviderConflict('Configuration changed');
  }
  await providerPermission(binding, memberId, current.rows);
  if (input.action === 'test') {
    if (current.state.provider !== 'openai' || !isActiveModel(input.model)) {
      throw new ProviderUnpriced('Unknown or unpriced model');
    }
    if (priceTableId !== input.priceTableId) {
      throw new ProviderConflict('Price changed');
    }
  }
  return { ...current, state: current.state, fresh };
}
/** Save the request once so a retry can return its receipt without resending the check. */
export async function requestProviderVerification(store: EventStore, binding: Binding,
  memberId: string, raw: unknown) {
  const input = providerVerificationSchema.parse(raw);
  const current = await checkRevision(store, binding, memberId, input);
  const data = requestedData(input, memberId);
  let type = 'provider.verification_requested';
  let payload: EventPayload = data;
  if (input.action === 'skip') {
    type = 'provider.verification_recorded';
    payload = { ...data, outcome: 'skipped' };
  }
  /** Find an earlier use of this command ID before appending another request. */
  function matches(row: (typeof current.rows)[number]) {
    return row.event.commandId === input.commandId;
  }
  const previous = current.rows.find(matches);
  if (previous) {
    if (previous.event.type !== type ||
      JSON.stringify(previous.event.data) !== JSON.stringify(payload)) {
      throw new ProviderConflict();
    }
    await current.fresh();
    return { receipt: providerReceipt(previous), created: false, input };
  }
  const receipt = await appendProvider(store, binding.silo, input.providerId, memberId,
    input.commandId, type, payload, current.rows.at(-1)?.sequence ?? 0, current.fresh);
  return { receipt, created: true, input };
}

/** Keep invalid command passes on the same refusal path as other provider access failures. */
export async function verifyProviderCapability(identity: { jwks: JSONWebKeySet; issuer: string },
  silo: string, raw: unknown, authorization?: string) {
  try {
    const checked = await verifyCommand(identity, raw, silo, authorization,
      'provider-verification');
    return checked.memberId;
  } catch {
    throw new ProviderRefused('Invalid provider capability');
  }
}
/** Gateway admission consumes the attempt before any upstream bytes are sent. */
export async function admitProviderVerification(actor: BudgetActor, binding: Binding,
  memberId: string, raw: unknown, options: ProviderVerificationOptions,
  path: string, body: string, reservationId?: string) {
  const input = providerVerificationSchema.parse(raw);
  if (input.action === 'skip') {
    throw new ProviderRefused();
  }
  const current = await checkRevision(actor.store, binding, memberId, input);
  checkGatewayRequest(input, current.state.provider, path, body);
  const data = requestedData(input, memberId);
  /** Require a saved request for this command before releasing the provider key. */
  function matches(row: (typeof current.rows)[number]) {
    return row.event.commandId === input.commandId;
  }
  const requested = current.rows.find(matches);
  if (requested?.event.type !== 'provider.verification_requested' ||
    JSON.stringify(requested.event.data) !== JSON.stringify(data)) {
    throw new ProviderRefused();
  }
  for (const row of current.rows) {
    if ((row.event.type === 'provider.verification_dispatched' ||
      row.event.type === 'provider.verification_recorded') &&
      eventData(row.event)['attemptId'] === input.commandId) {
      throw new ProviderRefused('Attempt already consumed');
    }
  }
  checkReservation(actor, input, requested.event.id, memberId, reservationId);
  await current.fresh();
  const key = await options.secrets.read(current.state.secretRef!);
  /** Use the original paid call in the dispatch record when a permit is present. */
  function matchesReservation(reservation: (typeof actor.state.reservations)[number]) {
    return reservation.id === reservationId;
  }
  const reservation = actor.state.reservations.find(matchesReservation);
  const modelCall = reservation?.call ?? {
    requestId: requested.event.id, model: 'provider-reachability', priceTableId,
    computerId: `provider-${input.providerId}`, assistantId: 'provider-verification',
    requesterId: memberId, conversationId: `provider-${input.providerId}`,
    turnId: input.commandId, threadId: input.commandId,
    payingGroupId: actor.state.defaultPayingGroupId, contextDigest: '0'.repeat(64),
  };
  const decisionId = reservationId ? `${requested.event.id}:allow` : requested.event.id;
  const dispatch = { callId: requested.event.id, decisionId, bodyDigest: sha256Hex(body),
    reservationId, modelCall };
  await actor.admitDispatch(dispatch, current.fresh);
  const payload = { ...data, ...(reservationId ? { reservationId } : {}) };
  await appendProvider(actor.store, binding.silo, input.providerId, memberId,
    `internal:provider:${input.commandId}:dispatch`, 'provider.verification_dispatched', payload,
    current.rows.at(-1)?.sequence ?? 0, current.fresh);
  return key;
}
/** Reject attempts to reuse a verification pass for a different route or prompt. */
function checkGatewayRequest(input: Verification, provider: string, path: string, body: string) {
  const routeAction = input.action === 'test' ? 'test' : 'reachability';
  const expectedPath = `/authorize/providers/${provider}/${routeAction}`;
  if (path !== expectedPath) {
    throw new ProviderRefused();
  }
  if (input.action === 'test' && body !== JSON.stringify(testBody(input.model))) {
    throw new ProviderRefused('Test body changed');
  }
  if (input.action === 'reachability' && body) {
    throw new ProviderRefused();
  }
}
/** Require a permit for paid tests and reject one on a reachability check. */
function checkReservation(actor: BudgetActor, input: Verification, requestedEventId: string,
  memberId: string, reservationId?: string) {
  if (input.action !== 'test') {
    if (reservationId) {
      throw new ProviderRefused();
    }
    return;
  }
  const modelId = input.model;
  const tariff = input.priceTableId;
  /** Require an unsettled permit for this request, member, model and tariff. */
  function matchesReservation(reservation: (typeof actor.state.reservations)[number]) {
    return reservation.id === reservationId && reservation.call.requestId === requestedEventId &&
      reservation.call.requesterId === memberId && reservation.call.model === modelId &&
      reservation.call.priceTableId === tariff && reservation.settledCents === undefined;
  }
  if (!actor.state.reservations.some(matchesReservation)) {
    throw new ProviderRefused();
  }
}
/** Keep the result on its original revision even if settings or permissions have changed. */
async function recordResult(actor: BudgetActor, binding: Binding, memberId: string,
  input: Verification, outcome: 'pass' | 'fail' | 'unknown' | 'budget_refused',
  reservationId?: string, settledCents?: number) {
  const payload = { ...requestedData(input, memberId), outcome, reservationId, settledCents };
  for (let retry = 0; retry < 3; retry++) {
    const rows = await history(actor.store, `provider-${input.providerId}`, binding.silo);
    try {
      return await appendProvider(actor.store, binding.silo, input.providerId, memberId,
        `internal:provider:${input.commandId}:result`, 'provider.verification_recorded',
        payload, rows.at(-1)?.sequence ?? 0, skipAuthorityForAdmittedAttempt);
    } catch (error) {
      if (!(error instanceof ProviderConflict)) {
        throw error;
      }
    }
  }
  throw new ProviderConflict('Result append conflicted');
}
/** Send each new check once and recover interrupted attempts without repeating a paid call. */
export async function runProviderVerification(actor: BudgetActor, binding: Binding,
  memberId: string, raw: unknown, authorization: string,
  options: ProviderVerificationOptions) {
  const requested = await requestProviderVerification(actor.store, binding, memberId, raw);
  const { input, receipt } = requested;
  if (input.action === 'skip') {
    return receipt;
  }
  if (!requested.created) {
    await finishUndispatchedVerification(actor, binding, memberId, input, receipt.changeId);
    return receipt;
  }
  let reservationId: string | undefined;
  try {
    if (input.action === 'test') {
      const reservation = await beginProviderTest(actor, binding, memberId, input,
        receipt.changeId, raw);
      reservationId = reservation.reservationId;
      await recordVerificationDecision(actor, binding.silo, receipt.changeId,
        reservationId, reservation.contextDigest);
    }
  } catch (error) {
    if (error instanceof BudgetRefused) {
      await recordResult(actor, binding, memberId, input, 'budget_refused');
      return receipt;
    }
    // No request reached the gateway. Close any call record before returning the refusal.
    let settledCents: number | undefined;
    if (reservationId) {
      await actor.releaseUndispatched(reservationId);
      settledCents = 0;
    }
    await recordResult(actor, binding, memberId, input, 'unknown', reservationId, settledCents);
    throw error;
  }
  const observed = await callProviderGateway(actor, binding, memberId, input,
    authorization, options, reservationId);
  await recordResult(actor, binding, memberId, input, observed.outcome,
    reservationId, observed.settledCents);
  return receipt;
}
/** Report a budget refusal only when a saved stop matches a call proven unsent. */
function undispatchedOutcome(actor: BudgetActor,
  reservation?: BudgetActor['state']['reservations'][number]): 'budget_refused' | 'unknown' {
  if (reservation?.dispatchGate !== 1 || reservation.outcome !== 'not_dispatched') {
    return 'unknown';
  }
  const call = reservation.call;
  for (const work of actor.state.stoppedWork) {
    if (work.conversationId === call.conversationId && work.turnId === call.turnId) {
      return 'budget_refused';
    }
  }
  return 'unknown';
}
/** Close timed-out attempts on the provider stream to prevent a late dispatch. */
async function finishUndispatchedVerification(actor: BudgetActor, binding: Binding,
  memberId: string, input: Verification, requestedEventId: string) {
  /** Look up the original call even when the retry carries no permit. */
  function matchesReservation(reservation: (typeof actor.state.reservations)[number]) {
    return reservation.call.requestId === requestedEventId;
  }
  const reservation = actor.state.reservations.find(matchesReservation);
  const payload = {
    ...requestedData(input, memberId), outcome: undispatchedOutcome(actor, reservation),
    reservationId: reservation?.id, settledCents: reservation?.settledCents,
  };
  /** Ignore checks by other commands on this same provider. */
  function matchesAttempt(row: StoredEvent) {
    return eventData(row.event)['attemptId'] === input.commandId;
  }
  /** Leave dispatched attempts to the original caller for settlement. */
  function isDispatch(row: StoredEvent) {
    return row.event.type === 'provider.verification_dispatched';
  }
  /** Avoid recording a second result when another retry finishes first. */
  function isResult(row: StoredEvent) {
    return row.event.type === 'provider.verification_recorded';
  }
  /** Find the start time when the original check never reached budget admission. */
  function isRequest(row: StoredEvent) {
    return row.event.id === requestedEventId;
  }
  for (let retry = 0; retry < 3; retry++) {
    const rows = await history(actor.store, `provider-${input.providerId}`, binding.silo);
    const request = rows.find(isRequest);
    const startedAt = reservation?.time ?? request?.event.time;
    if (!startedAt) {
      return;
    }
    const elapsedMs = actor.now().getTime() - Date.parse(startedAt);
    // Leave time for the first check to finish before a retry closes its attempt.
    if (elapsedMs <= GATEWAY_TIMEOUT_MS + RETRY_MARGIN_MS) {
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
          `internal:provider:${input.commandId}:result`, 'provider.verification_recorded',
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
  throw new ProviderConflict('Result append conflicted');
}
/** Finishing an existing attempt grants no new access and must survive later revocation. */
function skipAuthorityForAdmittedAttempt() {
  return Promise.resolve();
}
/** Record the paid test against the default payer before the gateway can dispatch it. */
async function beginProviderTest(actor: BudgetActor, binding: Binding, memberId: string,
  input: Extract<Verification, { action: 'test' }>, requestedEventId: string, raw: unknown) {
  const current = await checkRevision(actor.store, binding, memberId, input);
  const payingGroupId = actor.state.defaultPayingGroupId;
  if (!payingGroupId) {
    throw new ProviderRefused('Paying group unavailable');
  }
  const contextDigest = sha256HexOfJson(raw);
  const call = { requestId: requestedEventId, model: input.model, priceTableId,
    computerId: `provider-${input.providerId}`, assistantId: 'provider-verification',
    requesterId: memberId, conversationId: `provider-${input.providerId}`,
    turnId: input.commandId, threadId: input.commandId, payingGroupId, contextDigest };
  const reservationId = await actor.beginCall(call, current.fresh);
  return { reservationId, contextDigest };
}
/** Require an audit event linking the paid test to its permit before sending. */
async function recordVerificationDecision(actor: BudgetActor, silo: string,
  requestedEventId: string, reservationId: string, contextDigest: string) {
  const payload = { requestId: requestedEventId, route: 'model', outcome: 'allow',
    reason: 'provider_verification', contextDigest, permitId: reservationId };
  const audit = envelope(silo, `decision-${requestedEventId}`, 'decision.recorded', payload,
    `${requestedEventId}:allow`);
  const command = { event: audit, expectedSequence: 0 };
  const result = await actor.store.append(command);
  if (result.status !== 'appended') {
    throw new Error('Verification audit unavailable');
  }
}
/** Only a model list proves reachability. An unexpected reply leaves key validity unknown. */
function reachabilityOutcome(body: unknown): 'pass' | 'unknown' {
  if (providerModelListSchema.safeParse(body).success) {
    return 'pass';
  }
  return 'unknown';
}
/** Recheck access before sending and settle paid usage separately from reachability. */
async function callProviderGateway(actor: BudgetActor, binding: Binding, memberId: string,
  input: Verification, authorization: string, options: ProviderVerificationOptions,
  reservationId?: string
): Promise<{ outcome: 'pass' | 'fail' | 'unknown' | 'budget_refused'; settledCents?: number }> {
  let response: Response;
  let body: unknown;
  try {
    const current = await checkRevision(actor.store, binding, memberId, input);
    await current.fresh();
    const action = input.action === 'reachability' ? 'reachability' : 'test';
    const headers: Record<string, string> = { 'x-provider-token': authorization,
      'x-provider-command': Buffer.from(JSON.stringify(input)).toString('base64url'),
      'content-type': 'application/json' };
    if (reservationId) {
      headers['x-provider-reservation'] = reservationId;
    }
    // Never follow a redirect. The redirect target is not the provider, and following it
    // would send our check token and the request body to another server.
    const request: RequestInit = { method: 'GET', headers, redirect: 'manual',
      signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS) };
    if (input.action === 'test') {
      const body = testBody(input.model);
      request.method = 'POST';
      request.body = JSON.stringify(body);
    }
    const url = `${options.gatewayUrl}/providers/${current.state.provider}/${action}`;
    response = await fetch(url, request);
    if (!response.ok) {
      return gatewayFailure(actor, binding.silo, input, reservationId, response.status);
    }
    body = await response.json();
  } catch {
    return gatewayFailure(actor, binding.silo, input, reservationId);
  }
  if (input.action === 'reachability') {
    return { outcome: reachabilityOutcome(body) };
  }
  if (!reservationId || input.action !== 'test') {
    throw new ProviderRefused();
  }
  return settleProviderResponse(actor, binding.silo, input.model, reservationId, body);
}
/** Use dispatch evidence to distinguish an unsent test from a call with unknown cost. */
async function gatewayFailure(actor: BudgetActor, silo: string, input: Verification,
  reservationId?: string, responseStatus?: number
): Promise<{ outcome: 'fail' | 'unknown' | 'budget_refused'; settledCents?: number }> {
  const rows = await history(actor.store, `provider-${input.providerId}`, silo);
  /** Require dispatch evidence for this exact check before attributing a provider refusal. */
  function dispatchedAttempt(row: (typeof rows)[number]) {
    if (row.event.type !== 'provider.verification_dispatched') {
      return false;
    }
    return providerDispatchedSchema.parse(row.event.data).attemptId ===
      input.commandId;
  }
  const dispatched = rows.some(dispatchedAttempt);
  /** Check for gateway admission even when its provider event has yet to be saved. */
  function admittedReservation(dispatch: (typeof actor.state.dispatches)[number]) {
    return reservationId !== undefined && dispatch.reservationId === reservationId;
  }
  const admitted = actor.state.dispatches.some(admittedReservation);
  const keyRejected = responseStatus === 401 || responseStatus === 403;
  const definiteRejection = keyRejected || responseStatus === 429;
  if (reservationId) {
    /** Find the dispatch rules in force when the call was admitted. */
    function matchesReservation(reservation: (typeof actor.state.reservations)[number]) {
      return reservation.id === reservationId;
    }
    const reservation = actor.state.reservations.find(matchesReservation);
    if (!dispatched && !admitted && reservation?.dispatchGate === 1) {
      // Only a required final admission can prove that no request went upstream.
      await actor.releaseUndispatched(reservationId);
      return { outcome: undispatchedOutcome(actor, reservation), settledCents: 0 };
    }
    if (dispatched && definiteRejection) {
      await actor.effect(reservationId, undefined, 'error');
      await settleRecordedProviderEffect(actor, silo, reservationId);
      return { outcome: 'fail', settledCents: 0 };
    }
    // Admission may finish after the gateway gives up, so a stored dispatch alone
    // cannot distinguish a gateway outage from an upstream call with unknown cost.
    await actor.uncertain(reservationId, 'transport_failure');
  }
  if (dispatched && keyRejected && input.action === 'reachability') {
    return { outcome: 'fail' };
  }
  return { outcome: 'unknown' };
}
/** Charge reported usage even if the provider failed to return a usable answer. */
async function settleProviderResponse(actor: BudgetActor, silo: string, model: string,
  reservationId: string, body: unknown): Promise<{
    outcome: 'pass' | 'fail' | 'unknown'; settledCents?: number;
  }> {
  const responseBody = providerResponseSchema.safeParse(body);
  if (!responseBody.success) {
    await actor.uncertain(reservationId, 'missing_usage');
    return { outcome: 'unknown' };
  }
  const answer = responseBody.data;
  /** Ignore whitespace and metadata when testing for visible model output. */
  function hasText(content: NonNullable<(typeof answer.output)[number]['content']>[number]) {
    return content.type === 'output_text' && Boolean(content.text?.trim());
  }
  /** A completed response needs a message with readable text to pass verification. */
  function isAnswer(item: (typeof answer.output)[number]) {
    return item.type === 'message' && Boolean(item.content?.some(hasText));
  }
  const answered = answer.status === 'completed' && answer.output.some(isAnswer);
  const usage = { inputTokens: answer.usage.input_tokens,
    outputTokens: answer.usage.output_tokens,
    cachedInputTokens: answer.usage.input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: answer.usage.input_tokens_details?.cache_write_tokens ?? 0 };
  await actor.effect(reservationId, usage);
  await settleRecordedProviderEffect(actor, silo, reservationId);
  return { outcome: answered ? 'pass' : 'fail', settledCents: costCents(model,
    usage.inputTokens, usage.outputTokens, usage.cachedInputTokens, usage.cacheWriteTokens) };
}
/** Tie settlement to a stored usage receipt so retries can identify the same charge. */
async function settleRecordedProviderEffect(actor: BudgetActor, silo: string,
  reservationId: string) {
  const rows = await history(actor.store, `effect-${reservationId}`, silo);
  const observed = rows.at(-1);
  if (!observed || observed.event.type !== 'effect.observed') {
    throw new Error('Usage unavailable');
  }
  await actor.settleRecorded(reservationId, observed.event.id);
}
