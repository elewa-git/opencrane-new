/**
 * @file Record a local OAuth revocation after checking the membership and refresh lock.
 * The worker handles disconnection at the provider separately.
 */
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';

import { authorityFence } from '@opencrane/authz-checks/authority';
import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberRole } from '@opencrane/events-people-membership';
import { activeMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';
import type { Db } from '@opencrane/projections/db';
import { personalRevokeReceiptSchema } from '@opencrane/protocol-tools-personal';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';

import { refreshInput } from '@opencrane/tools-accounts-oauth-renewal/request';
import { prepareRevoke } from './oauth-revoke.ts';

const accessReadMilliseconds = 10_000;
const revokeRefused = 'OAuth revoke refused';
const revokeUnavailable = 'OAuth revoke unavailable';

/** Save local revocation only. Provider revocation and private retirement need a separate worker. */
export async function revokePersonalOAuth(store: EventStore, binding: Binding,
  actorId: string, raw: z.input<typeof refreshInput>, db: Pick<Db, 'lock'>)
{
  try {
    const input = refreshInput.parse(raw);
    recordIdSchema.parse(actorId);
    if (actorId !== input.userId) {
      throw new MemberAccessRefused(revokeRefused);
    }
    const profile = { ...input, siloId: binding.silo };
    /** Record local revocation only while the member still has access. */
    async function revoke()
    {
      const subject = `connection-${input.userId}-${input.serverId}-${input.profileId}`;
      const prepared = await prepareRevoke(store, binding.silo, subject, input);
      const membership = await currentMembership(store, binding.silo, actorId,
        undefined, performance.now() + accessReadMilliseconds);
      const subjects = [...membership.positions.keys()];
      const fresh = await authorityFence(store, performance.now(), subjects);
      const options = { requiredRole: MemberRole.Member, membership, fresh };
      // Decide access once, even when loading the target failed. Keep any refusal final.
      await activeMember(store, binding, actorId, options);
      if (!prepared) {
        throw new Error(revokeUnavailable);
      }
      if (prepared.original) {
        return revokeReceipt(prepared.original, input.expectedGeneration);
      }
      const command = { event: prepared.event, expectedSequence: prepared.sequence,
        historyChecked: true as const, deadline: fresh.deadline, checkAccess: fresh };
      await fresh();
      const result = await store.append(command);
      if (result.status !== AppendStatus.Appended) {
        throw new Error(revokeUnavailable);
      }
      const deadline = performance.now() + accessReadMilliseconds;
      const saved = await readEventAt(store, subject, result.sequence, deadline);
      if (!saved || !isDeepStrictEqual(saved.event, prepared.event)) {
        throw new Error(revokeUnavailable);
      }
      return revokeReceipt(saved, input.expectedGeneration);
    }
    // Share the refresh lock so a waiting worker sees the revoke before it can send.
    return await withConnectionStage(db, profile, revoke);
  } catch (error) {
    if (error instanceof MemberAccessRefused) {
      throw new MemberAccessRefused(revokeRefused);
    }
    // eslint-disable-next-line preserve-caught-error -- Keep private dependency values out of replies.
    throw new Error(revokeUnavailable);
  }
}

/** Confirm only the local change without exposing account credentials. */
function revokeReceipt(row: StoredEvent, generation: number)
{
  const status = personalRevokeReceiptSchema.shape.status.value;
  return { status, sequence: row.sequence, generation,
    changeRef: row.event.commandId, callsAvailable: false as const };
}
