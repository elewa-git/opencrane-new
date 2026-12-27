/** @file Keep active credentials and remove a private copy only when its history permits it. */

import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  ActivationReason, connectionCreatedDataSchema,
} from '@opencrane/events-connections/accounts';
import { ProfileEventType, ProfileReason } from '@opencrane/events-connections/profiles';
import { sha256HexOfJson } from '@opencrane/events-digest';
import type { Db } from '@opencrane/projections/db';
import { personalProfileMetadataSchema } from '@opencrane/protocol-tools-personal';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import type { ConnectionStage, CustodyStage } from '@opencrane/secrets-stages/types';
import {
  companyStage, CustodyStatus, listedCandidates, personalStage,
} from '@opencrane/secrets-stages/values';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';

import type { ConnectionCleanupStore, ConnectionScanStore } from '@opencrane/tools-accounts/options';
import { retireExpiredAccess } from '@opencrane/tools-accounts-oauth-retention/expiry';

/** Bound each history read and each attempt to close an expired operation. */
export const maintenanceTimeoutMs = 10_000;

/** Leave the copy for a later attempt when ownership or removal remains uncertain. */
export const credentialRetained = 'retained';

/** No private copy remains for the saved operation. */
const credentialAbsent = 'absent';

/** Report whether the next scan can continue from this page. */
export const ScanPageStatus = {
  /** A list failure leaves the same page to be checked on a later pass. */
  Uncertain: 'unknown',
  /** Every listed copy has been considered and the counts may be logged. */
  Scanned: 'scanned',
} as const;

const retained = { status: credentialRetained } as const;
const profileStatus = personalProfileMetadataSchema.shape.status.enum;

/** Reconcile one private candidate during live maintenance, never during event replay. */
export async function reconcileConnectionStage(store: EventStore, db: Pick<Db, 'lock'>,
  custody: ConnectionCleanupStore, input: CustodyStage)
{
  if (input.purpose === companyStage) {
    return retained;
  }
  const stage = input;
  // Keep private attempts until their deadline, then check whether they hold expired access.
  if (stage.attemptId !== undefined && Date.now() < stage.appendUntil) {
    return retained;
  }
  /** Read current ownership under the profile lock before removing any private copy. */
  async function reconcile()
  {
    // Read under the lock before rebuilding missing private records from saved identities.
    const subject = `connection-${stage.userId}-${stage.serverId}-${stage.profileId}`;
    const deadline = performance.now() + maintenanceTimeoutMs;
    let rows = await history(store, subject, stage.siloId, deadline);
    if (stage.attemptId !== undefined) {
      return retireExpiredAccess(custody, rows, stage);
    }
    // Leave OAuth copies to their worker, which must contact the provider before retirement.
    if (rows.some(isOAuthGeneration)) {
      return retained;
    }
    const original = savedIdentity(rows, stage);
    const recovered = await custody.recover(stage, original);
    if (recovered.status === CustodyStatus.NotFound && original) {
      return { status: credentialAbsent } as const;
    }
    if (recovered.status !== CustodyStatus.Recovered ||
        !recovered.identity || stage.purpose !== personalStage) {
      return retained;
    }
    let state = foldConnection(rows);
    const reference = `secret:${recovered.identity.reference}`;
    // A saved activation already occupies its append position, even before the deadline.
    if (currentOrPending(state, reference, stage, original !== undefined)) {
      return retained;
    }
    if (state.sequence === stage.expectedSequence) {
      if (!await closeOperation(store, stage, subject, rows)) {
        return retained;
      }
      rows = await history(store, subject, stage.siloId, performance.now() + maintenanceTimeoutMs);
      state = foldConnection(rows);
    }
    // Require a saved conflict, not a timeout. It defeats even a publish still in flight.
    if (!hasSavedConflict(state, rows, stage)) {
      return retained;
    }
    const removed = await custody.remove(stage, recovered.identity);
    if (removed.status !== CustodyStatus.Deleted) {
      return retained;
    }
    return { status: CustodyStatus.Deleted } as const;
  }
  try {
    return await withConnectionStage(db, stage, reconcile);
  } catch {
    // Keep material and hide dependency errors, which can contain private response bytes.
    return retained;
  }
}

/** Keep a copy when its expected account history cannot be proved. */
function hasSavedConflict(state: ReturnType<typeof foldConnection>, rows: StoredEvent[],
  stage: ConnectionStage)
{
  if (state.sequence <= stage.expectedSequence) {
    return false;
  }
  const lastType = rows.at(-1)?.event.type;
  return state.status === profileStatus.saved_unverified ||
    lastType === ProfileEventType.Revoked ||
    state.closedOperations.includes(stage.operationId);
}

/** Leave saved provider credentials for separate revocation. */
function isOAuthGeneration(row: StoredEvent)
{
  const parsed = connectionCreatedDataSchema.safeParse(row.event.data);
  return parsed.success && parsed.data.activation?.reason === ActivationReason.OAuthConfirmed;
}

/** Keep the selected credential and any copy that can still be saved. */
function currentOrPending(state: ReturnType<typeof foldConnection>, reference: string,
  stage: ConnectionStage, confirmed: boolean)
{
  if (state.data?.secretRef === reference) {
    return true;
  }
  return !confirmed && Date.now() <= stage.appendUntil;
}

/** Close the expected append position before deleting an unused private copy. */
async function closeOperation(store: EventStore, stage: ConnectionStage,
  subject: string, rows: StoredEvent[])
{
  const eventId = sha256HexOfJson([stage.siloId, subject, ProfileEventType.OperationClosed,
    stage.operationId]);
  const data = { userId: stage.userId, serverId: stage.serverId, profile: stage.profileId,
    operationId: stage.operationId, generation: stage.generation,
    expectedSequence: stage.expectedSequence, appendUntil: stage.appendUntil,
    reason: ProfileReason.AppendDeadlinePassed };
  const event = envelope(stage.siloId, subject, ProfileEventType.OperationClosed, data,
    eventId, new Date(Date.now()));
  const proposed = { event, sequence: stage.expectedSequence + 1 };
  const state = foldConnection([...rows, proposed]);
  if (!state.closedOperations.includes(stage.operationId)) {
    return false;
  }
  const command = { event, expectedSequence: stage.expectedSequence,
    historyChecked: true as const, deadline: performance.now() + maintenanceTimeoutMs };
  const result = await store.append(command);
  return result.status === AppendStatus.Appended;
}

/** Trust only an activation that matches all fields of the private record. */
function savedIdentity(rows: StoredEvent[], stage: ConnectionStage)
{
  /** Locate the event that first recorded this operation. */
  function originalOperation(row: StoredEvent)
  {
    return row.event.id === stage.operationId;
  }
  const index = rows.findIndex(originalOperation);
  if (index < 0) {
    return undefined;
  }
  const preceding = rows.slice(0, index + 1);
  const saved = foldConnection(preceding).data;
  if (!saved || saved.activation.operationId !== stage.operationId) {
    return undefined;
  }
  const activation = saved.activation;
  const recorded = { siloId: rows[index]!.event.silo, userId: saved.userId,
    serverId: saved.serverId, profileId: saved.profile, connectionId: activation.connectionId,
    purpose: activation.purpose, generation: activation.generation,
    endpointDigest: activation.endpointDigest, operationId: activation.operationId,
    expectedSequence: activation.expectedSequence, appendUntil: activation.appendUntil };
  const supplied: Record<string, ConnectionStage[keyof ConnectionStage]> = stage;
  for (const [field, value] of Object.entries(recorded)) {
    if (value !== supplied[field]) {
      return undefined;
    }
  }
  return { reference: saved.secretRef.slice('secret:'.length), uid: activation.uid,
    resourceVersion: activation.resourceVersion };
}

/** Advance one scan page. Keep the continuation private and retry failed pages unchanged. */
export async function reconcileConnectionPage(store: EventStore, db: Pick<Db, 'lock'>,
  custody: ConnectionScanStore,
  silo: string, continuation?: string)
{
  try {
    const page = await custody.candidates(continuation);
    if (page.status !== listedCandidates) {
      return { status: ScanPageStatus.Uncertain } as const;
    }
    let deleted = 0;
    for (const stage of page.stages) {
      // Keep other silos' copies without consulting this worker's event store or journal.
      if (stage.siloId !== silo) {
        continue;
      }
      const result = await reconcileConnectionStage(store, db, custody, stage);
      if (result.status === CustodyStatus.Deleted) {
        deleted += 1;
      }
    }
    return { status: ScanPageStatus.Scanned, examined: page.stages.length,
      deleted, continuation: page.continuation } as const;
  } catch {
    return { status: ScanPageStatus.Uncertain } as const;
  }
}
