import { serverEvent } from '@opencrane/event-store/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { type Binding, authorityFence } from '@opencrane/authz';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionRevokedDataSchema } from '@opencrane/events/connections';
import type { Db } from '@opencrane/projections';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId, foldConnection } from '@opencrane/models';
import { withConnectionStage } from '@opencrane/secrets';
import { activeMember, MemberAccessRefused } from '@opencrane/people';
import { refreshInput } from './oauth-refresh.ts';
import { currentMembership } from '@opencrane/people';

type Input = z.infer<typeof refreshInput>;
const actorSchema = recordIdSchema;

/** Save local revocation only. Provider revocation and private retirement need a separate worker. */
export async function revokePersonalOAuth(store: EventStore, binding: Binding,
  actorId: string, raw: z.input<typeof refreshInput>, db: Pick<Db, 'lock'>) {
  try {
    const input = refreshInput.parse(raw);
    actorSchema.parse(actorId);
    if (actorId !== input.userId) {
      throw new MemberAccessRefused('OAuth revoke refused');
    }
    const profile = { ...input, siloId: binding.silo };
    /** Record local revocation only while the member still has access. */
    async function revoke() {
      const subject = `connection-${input.userId}-${input.serverId}-${input.profileId}`;
      const prepared = await prepareRevoke(store, binding.silo, subject, input);
      const membership = await currentMembership(store, binding.silo, actorId,
        undefined, performance.now() + 10_000);
      const subjects = [...membership.positions.keys()];
      const fresh = await authorityFence(store, performance.now(), subjects);
      const options = { requiredRole: 'member' as const, membership, fresh };
      // Decide access once, even when loading the target failed. Keep any refusal final.
      await activeMember(store, binding, actorId, options);
      if (!prepared) {
        throw new Error('OAuth revoke unavailable');
      }
      if (prepared.original) {
        return revokeReceipt(prepared.original, input.expectedGeneration);
      }
      const command = { event: prepared.event, expectedSequence: prepared.sequence,
        historyChecked: true as const, deadline: fresh.deadline, checkAccess: fresh };
      await fresh();
      const result = await store.append(command);
      if (result.status !== 'appended') {
        throw new Error('OAuth revoke unavailable');
      }
      const saved = await readEventAt(store, subject, result.sequence, performance.now() + 10_000);
      if (!saved || !isDeepStrictEqual(saved.event, prepared.event)) {
        throw new Error('OAuth revoke unavailable');
      }
      return revokeReceipt(saved, input.expectedGeneration);
    }
    // Share the refresh lock so a waiting worker sees the revoke before it can send.
    return await withConnectionStage(db, profile, revoke);
  } catch (error) {
    if (error instanceof MemberAccessRefused) {
      throw new MemberAccessRefused('OAuth revoke refused');
    }
    // eslint-disable-next-line preserve-caught-error -- Keep private dependency values out of replies.
    throw new Error('OAuth revoke unavailable');
  }
}

/** Check the earlier receipt or identify the exact generation to revoke. */
export async function prepareRevoke(store: EventStore, siloId: string, subject: string, input: Input) {
  try {
    const rows = await history(store, subject, siloId, performance.now() + 10_000);
    const last = rows.at(-1);
    const original = last?.event.type === 'connection.revoked' ? last : undefined;
    const preceding = original ? rows.slice(0, -1) : rows;
    const state = revokeGeneration(preceding, input);
    for (const row of rows) {
      if (row.event.commandId === input.changeRef && row !== original) {
        return undefined;
      }
    }
    const operationId = connectionOperationId(siloId, subject, `${state.operationId}-revoke`);
    const payload = { userId: input.userId,
      serverId: input.serverId, profile: input.profileId, revokedBy: input.userId,
      expectedSequence: state.sequence, reason: 'owner_requested' };
    const data = connectionRevokedDataSchema.parse(payload);
    const time = original ? new Date(original.event.time) : new Date();
    const event = serverEvent({ ...envelope(siloId, subject, 'connection.revoked', data, operationId, time),
      commandId: original?.event.commandId ?? input.changeRef,
      principal: { kind: 'human' as const, id: input.userId } });
    if (original && (original.sequence <= state.sequence ||
        !isDeepStrictEqual(original.event, event))) {
      return undefined;
    }
    return { event, original, sequence: state.sequence, preceding };
  } catch {
    // Defer target and history failures until after the caller's current access decision.
    return undefined;
  }
}

/** Recover the saved generation that the request names. */
function revokeGeneration(rows: StoredEvent[], input: Input) {
  const state = foldConnection(rows);
  const saved = state.data;
  const activation = saved?.activation;
  /** Match the original account event to the requested generation. */
  function isGeneration(row: StoredEvent) {
    return row.event.id === activation?.operationId;
  }
  const generation = rows.find(isGeneration);
  if (!saved || activation?.reason !== 'oauth_confirmed' ||
      saved.userId !== input.userId || saved.serverId !== input.serverId ||
      saved.profile !== input.profileId || activation.connectionId !== input.connectionId ||
      activation.generation !== input.expectedGeneration ||
      generation?.sequence !== input.expectedSequence) {
    throw new Error('OAuth revoke unavailable');
  }
  return { sequence: state.sequence, operationId: activation.operationId };
}

/** Confirm only the local change without exposing account credentials. */
function revokeReceipt(row: StoredEvent, generation: number) {
  return { status: 'revoked' as const, sequence: row.sequence, generation,
    changeRef: row.event.commandId, callsAvailable: false as const };
}
