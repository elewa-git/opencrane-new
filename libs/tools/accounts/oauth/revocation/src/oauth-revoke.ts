/** @file Prepare a revocation from saved account history for the command and the cleanup worker. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionRevokedDataSchema } from '@opencrane/events-connections/profiles';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import type { refreshInput } from '@opencrane/tools-accounts-oauth-renewal/request';

type Input = z.infer<typeof refreshInput>;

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
