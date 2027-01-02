/** @file Check who authorised a provider test and what their permit allows the gateway to send. */
import { verifyCommand } from '@opencrane/auth-tokens/command-capability';
import type { UnverifiedCommand } from '@opencrane/models-decision-request/types';
import { testBody, verificationAgentId } from '@opencrane/protocol-models-verification';
import { CheckAction } from '@opencrane/protocol-models-verification/command.types';

import type { BudgetActor } from '@opencrane/budgets-actor';
import { ProviderRefused } from '@opencrane/models-providers-registry';
import type { DecisionIssuer } from '@opencrane/models-decisions-commands/types';
import type { Verification } from './provider-verification.types.ts';

/** Keep invalid command passes on the same refusal path as other provider access failures. */
export async function verifyProviderCapability(identity: DecisionIssuer,
  silo: string, raw: UnverifiedCommand, authorization?: string)
{
  try {
    const checked = await verifyCommand(identity, raw, silo, authorization,
      verificationAgentId);
    return checked.memberId;
  } catch (cause) {
    throw new ProviderRefused('Invalid provider capability', { cause });
  }
}

/** Reject attempts to reuse a verification pass for a different route or prompt. */
export function checkGatewayRequest(input: Verification, provider: string, path: string, body: string)
{
  if (input.action === CheckAction.Skip)
    throw new ProviderRefused();
  const expectedPath = `/authorize/providers/${provider}/${input.action}`;
  if (path !== expectedPath) {
    throw new ProviderRefused();
  }
  if (input.action === CheckAction.Test && body !== JSON.stringify(testBody(input.model))) {
    throw new ProviderRefused('Test body changed');
  }
  if (input.action === CheckAction.Reachability && body) {
    throw new ProviderRefused();
  }
}

/** Require a permit for paid tests and reject one on a reachability check. */
export function checkReservation(actor: BudgetActor, input: Verification, requestedEventId: string,
  memberId: string, reservationId?: string)
{
  if (input.action !== CheckAction.Test) {
    if (reservationId) {
      throw new ProviderRefused();
    }
    return;
  }
  const modelId = input.model;
  const tariff = input.priceTableId;
  /** Require an unsettled permit for this request, member, model and tariff. */
  function matchesReservation(reservation: (typeof actor.state.reservations)[number])
  {
    return reservation.id === reservationId && reservation.call.requestId === requestedEventId &&
      reservation.call.requesterId === memberId && reservation.call.model === modelId &&
      reservation.call.priceTableId === tariff && reservation.settledCents === undefined;
  }
  if (!actor.state.reservations.some(matchesReservation)) {
    throw new ProviderRefused();
  }
}
