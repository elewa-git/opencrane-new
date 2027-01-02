/**
 * @file
 * Release a provider key for one saved check.
 *
 * Agent Gateway calls this just before it contacts the provider. Each saved check can be sent once.
 */
import { UnmeteredCall } from '@opencrane/budgets-reservations/dispatch';
import { sha256Hex } from '@opencrane/events-digest';
import { ProviderEventType } from '@opencrane/events-models-providers/choices';
import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import { providerVerificationSchema } from '@opencrane/protocol-models-verification/request';
import type { Binding } from '@opencrane/authz/client';
import { verificationAgentId } from '@opencrane/protocol-models-verification';
import { priceTableId } from '@opencrane/models-pricing';
import { data as eventData } from '@opencrane/events-envelope/fields';
import type { BudgetActor } from '@opencrane/budgets-actor';
import { appendProvider, ProviderRefused } from '@opencrane/models-providers-registry';

import { checkGatewayRequest, checkReservation } from './provider-permission.ts';
import type { ProviderCommand, ProviderDispatch } from './provider-verification.types.ts';
import type { ProviderVerificationOptions } from './provider-routes.types.ts';
import { checkRevision, requestedData } from './provider-check-request.procedure.ts';

const emptyContextDigest = '0'.repeat(64);

/** Gateway admission consumes the attempt before any upstream bytes are sent. */
export async function admitProviderVerification(actor: BudgetActor, binding: Binding,
  command: ProviderCommand, options: ProviderVerificationOptions, request: ProviderDispatch)
{
  const { memberId, raw } = command;
  const { path, body, reservationId } = request;
  const input = providerVerificationSchema.parse(raw);
  if (input.action === CheckAction.Skip) {
    throw new ProviderRefused();
  }
  const current = await checkRevision(actor.store, binding, memberId, input);
  checkGatewayRequest(input, current.state.provider, path, body);
  const data = requestedData(input, memberId);
  /** Require a saved request for this command before releasing the provider key. */
  function matches(row: (typeof current.rows)[number])
  {
    return row.event.commandId === input.commandId;
  }
  const requested = current.rows.find(matches);
  if (requested?.event.type !== ProviderEventType.VerificationRequested ||
    JSON.stringify(requested.event.data) !== JSON.stringify(data)) {
    throw new ProviderRefused();
  }
  for (const row of current.rows) {
    if ((row.event.type === ProviderEventType.VerificationDispatched ||
      row.event.type === ProviderEventType.VerificationRecorded) &&
      eventData(row.event)['attemptId'] === input.commandId) {
      throw new ProviderRefused('Attempt already consumed');
    }
  }
  checkReservation(actor, input, requested.event.id, memberId, reservationId);
  await current.fresh();
  const key = await options.secrets.read(current.state.secretRef!);
  /** Use the original paid call in the dispatch record when a permit is present. */
  function matchesReservation(reservation: (typeof actor.state.reservations)[number])
  {
    return reservation.id === reservationId;
  }
  const reservation = actor.state.reservations.find(matchesReservation);
  const modelCall = reservation?.call ?? {
    requestId: requested.event.id, model: UnmeteredCall.ProviderCheck, priceTableId,
    computerId: `provider-${input.providerId}`, assistantId: verificationAgentId,
    requesterId: memberId, conversationId: `provider-${input.providerId}`,
    turnId: input.commandId, threadId: input.commandId,
    payingGroupId: actor.state.defaultPayingGroupId, contextDigest: emptyContextDigest,
  };
  const decisionId = reservationId ? `${requested.event.id}:allow` : requested.event.id;
  const dispatch = { callId: requested.event.id, decisionId, bodyDigest: sha256Hex(body),
    reservationId, modelCall };
  await actor.admitDispatch(dispatch, current.fresh);
  const payload = { ...data, ...(reservationId ? { reservationId } : {}) };
  await appendProvider(actor.store, binding.silo, input.providerId, memberId,
    `internal:provider:${input.commandId}:dispatch`, ProviderEventType.VerificationDispatched, payload,
    current.rows.at(-1)?.sequence ?? 0, current.fresh);
  return key;
}
