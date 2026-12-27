/** @file Recheck a member's saved account before removing a superseded private copy. */

import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { HandlerQueue } from '@opencrane/events/handlers';
import {
  AccountEventType, ActivationReason, connectionRefreshedDataSchema,
} from '@opencrane/events-connections/accounts';
import {
  connectionRevokedDataSchema, ProfileEventType, ProfileReason,
} from '@opencrane/events-connections/profiles';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';
import type { Db } from '@opencrane/projections/db';
import { personalProfileMetadataSchema } from '@opencrane/protocol-tools-personal';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';

import {
  credentialRetained, maintenanceTimeoutMs, reconcileConnectionStage,
} from './connection-reconciliation.ts';
import type { ConnectionCleanupStore } from '@opencrane/tools-accounts/options';

/** Pass revoked OAuth credentials to the worker that can contact the provider. */
const providerRevocation = 'oauth_revoke';

/** Keep the queue failure independent of private responses and account details. */
const cleanupFailure = 'Connection cleanup unavailable';

const profileStatus = personalProfileMetadataSchema.shape.status.enum;

/** Require a saved change the two cleanup schemas can validate, even for a replayed job. */
const cleanupEvents: readonly string[] = [ProfileEventType.Revoked, AccountEventType.Refreshed];

/** Check the recorded change and its owner before considering earlier credentials. */
function confirmedChange(rows: StoredEvent[], trigger: EventEnvelope)
{
  /** Locate the saved event before comparing its full contents. */
  function matches(row: StoredEvent)
  {
    return isDeepStrictEqual(row.event, trigger);
  }
  const index = rows.findIndex(matches);
  if (index < 0) {
    return false;
  }
  const preceding = rows.slice(0, index);
  const previous = foldConnection(preceding);
  if (trigger.type === AccountEventType.Refreshed) {
    const throughChange = rows.slice(0, index + 1);
    return foldConnection(throughChange).data?.activation.operationId === trigger.id;
  }
  const parsed = connectionRevokedDataSchema.safeParse(trigger.data);
  if (parsed.success && previous.data?.activation.reason === ActivationReason.OAuthConfirmed) {
    return providerRevocation;
  }
  return parsed.success && previous.status === profileStatus.saved_unverified &&
    parsed.data.expectedSequence === previous.sequence &&
    parsed.data.reason === ProfileReason.OwnerRequested &&
    parsed.data.revokedBy === parsed.data.userId &&
    trigger.principal?.kind === PrincipalKind.Human && trigger.principal.id === parsed.data.userId;
}

/** Build a list of private copies only from accepted account activations. */
function savedStages(rows: StoredEvent[])
{
  const stages: ConnectionStage[] = [];
  const preceding: StoredEvent[] = [];
  for (const row of rows) {
    preceding.push(row);
    const saved = foldConnection(preceding).data;
    if (!saved || saved.activation.operationId !== row.event.id) {
      continue;
    }
    const activation = saved.activation;
    const stage: ConnectionStage = { siloId: row.event.silo, userId: saved.userId,
      serverId: saved.serverId, profileId: saved.profile, connectionId: activation.connectionId,
      purpose: activation.purpose, generation: activation.generation,
      endpointDigest: activation.endpointDigest, operationId: activation.operationId,
      expectedSequence: activation.expectedSequence, appendUntil: activation.appendUntil };
    stages.push(stage);
  }
  return stages;
}

/** Clean saved replacements in live workers. Replay only rebuilds the connection fold. */
export function connectionCleanupHandler(store: EventStore, db: Pick<Db, 'lock'>,
  custody: ConnectionCleanupStore, silo: string)
{
  /** Ignore changes from another silo and leave provider revocation to its own worker. */
  async function cleanup(trigger: EventEnvelope)
  {
    try {
      if (trigger.silo !== silo || !cleanupEvents.includes(trigger.type)) {
        return;
      }
      const schema = trigger.type === ProfileEventType.Revoked
        ? connectionRevokedDataSchema : connectionRefreshedDataSchema;
      const parsed = schema.safeParse(trigger.data);
      if (!parsed.success) {
        return;
      }
      const data = parsed.data;
      const subject = `connection-${data.userId}-${data.serverId}-${data.profile}`;
      if (trigger.subject !== subject) {
        return;
      }
      const deadline = performance.now() + maintenanceTimeoutMs;
      const rows = await history(store, subject, silo, deadline);
      const confirmed = confirmedChange(rows, trigger);
      // Keep OAuth material for the separate provider revocation and retirement worker.
      if (confirmed === providerRevocation) {
        return;
      }
      if (!confirmed) {
        throw new Error(cleanupFailure);
      }
      const current = foldConnection(rows).data?.activation.operationId;
      const stages = savedStages(rows);
      for (const stage of stages) {
        if (stage.operationId === current) {
          continue;
        }
        // Recheck under the profile lock; the queue's earlier read grants no deletion right.
        const result = await reconcileConnectionStage(store, db, custody, stage);
        if (result.status === credentialRetained) {
          throw new Error(cleanupFailure);
        }
      }
    } catch {
      // Keep private transport errors out of queue diagnostics. Let the runtime retry.
      throw new Error(cleanupFailure);
    }
  }
  return registerHandler(HandlerQueue.CleanupConnection, cleanup);
}
