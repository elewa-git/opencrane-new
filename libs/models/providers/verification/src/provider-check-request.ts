/**
 * @file
 * Save an administrator's request to check a provider.
 *
 * The request is recorded before anything is sent, so a repeated click returns the first receipt
 * and does not pay for a second test.
 */
import {
  ProviderCheckKind,
  ProviderCheckOutcome,
  ProviderEventType,
  ProviderService,
} from '@opencrane/events-models-providers/choices';
import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import { providerVerificationSchema } from '@opencrane/protocol-models-verification/request';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { UnverifiedCommand } from '@opencrane/models-decision-request/types';
import { isActiveModel, priceTableId } from '@opencrane/models-pricing';
import {
  appendProvider,
  providerAuthority,
  providerHistory,
  providerReceipt,
  ProviderConflict,
  ProviderUnpriced,
  providerPermission,
} from '@opencrane/models-providers-registry';

import type { Verification } from './provider-verification.types.ts';

/** Bind a retry to the original member, provider revision and verification action. */
export function requestedData(input: Verification, memberId: string)
{
  const kind = input.action === CheckAction.Reachability
    ? ProviderCheckKind.Reachability
    : ProviderCheckKind.Model;
  const base = {
    providerId: input.providerId, revision: input.expectedRevision,
    changedBy: memberId, attemptId: input.commandId, kind,
  };
  if (input.action === CheckAction.Test) {
    return { ...base, model: input.model };
  }
  return base;
}

/** Reject a test if permission, provider credentials or the selected tariff have changed. */
export async function checkRevision(store: EventStore, binding: Binding,
  memberId: string, input: Verification)
{
  const fresh = await providerAuthority(store, binding, memberId);
  fresh.include(`provider-${input.providerId}`);
  const current = await providerHistory(store, binding.silo, input.providerId, fresh.deadline);
  if (!current.state?.secretRef || current.state.retired ||
    current.state.revision !== input.expectedRevision) {
    throw new ProviderConflict('Configuration changed');
  }
  await providerPermission(binding, memberId, current.rows);
  if (input.action === CheckAction.Test) {
    if (current.state.provider !== ProviderService.OpenAI || !isActiveModel(input.model)) {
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
  memberId: string, raw: UnverifiedCommand)
{
  const input = providerVerificationSchema.parse(raw);
  const current = await checkRevision(store, binding, memberId, input);
  const data = requestedData(input, memberId);
  let type: typeof ProviderEventType.VerificationRequested |
    typeof ProviderEventType.VerificationRecorded = ProviderEventType.VerificationRequested;
  let payload: EventPayload = data;
  if (input.action === CheckAction.Skip) {
    type = ProviderEventType.VerificationRecorded;
    payload = { ...data, outcome: ProviderCheckOutcome.Skipped };
  }
  /** Find an earlier use of this command ID before appending another request. */
  function matches(row: (typeof current.rows)[number])
  {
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
