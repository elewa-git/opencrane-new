/** @file Save one close record for each relay and finish the save after a restart. */
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { egressDestinationSchema } from '@opencrane/events-egress';
import {
  EgressCloseReason,
  egressCloseSchema,
  egressObservationId,
  egressObservationSchema,
} from '@opencrane/events-egress/observations';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { parseEventByType } from '@opencrane/events/parse';

import { checkedEvidence, readEvidence, saveEvidence } from './egress-evidence.infra.ts';
import { receiptRefusalMessage, ReceiptStatus, type Binding, type Status } from './models/egress-receipt.model.ts';

/** Prepare one observation for a relay and check any copy left by a restart. */
export async function createEgressReceipt(store: Pick<EventStore, 'append' | 'readStream'>,
  silo: string, requested: Binding, directory: string)
{
  const requestedDestination = { host: requested.host, port: requested.port };
  const destination = egressDestinationSchema.parse(requestedDestination);
  const binding = { ...requested, ...destination };
  const observationId = egressObservationId(silo, binding.permitId);
  const subject = `egress-${binding.requestId}`;
  const file = join(directory, `${observationId}.jsonl`);
  const destinationDigest = sha256HexOfJson([binding.host, binding.port]);
  let pending: EventEnvelope | undefined;
  let status: Status = ReceiptStatus.Pending;
  let writing: Promise<Status> | undefined;

  const retained = await readEvidence(file);
  if (retained !== undefined) {
    pending = checkedEvidence(retained, silo, binding, destinationDigest);
  }

  /** Capture the relay outcome without claiming delivery to a remote application. */
  function capture(raw: unknown)
  {
    try {
      const relay = egressCloseSchema.parse(raw);
      let outcome: 'unknown' | 'error' = 'unknown';
      if (relay.reason === EgressCloseReason.Failed || relay.reason === EgressCloseReason.Refused) {
        outcome = 'error';
      }
      const data = { requestId: binding.requestId, permitId: binding.permitId,
        channel: binding.channel, destinationDigest, observationId, outcome, relay };
      const event = envelope(silo, subject, 'egress.observed', data, observationId,
        new Date(relay.closedAt));
      const valid = checkedEvidence(event, silo, binding, destinationDigest);
      if (pending && JSON.stringify(pending) !== JSON.stringify(valid)) {
        return false;
      }
      pending = valid;
      void retry();
      return true;
    } catch {
      return false;
    }
  }
  /** Check the event store for a previously saved observation. */
  async function saved() {
    for await (const row of store.readStream(subject, 1, performance.now() + 1000)) {
      const event = checkedEvidence(row.event, silo, binding, destinationDigest);
      if (JSON.stringify(event) !== JSON.stringify(pending)) {
        return ReceiptStatus.Refused;
      }
      return ReceiptStatus.Saved;
    }
    return ReceiptStatus.Pending;
  }
  /** Keep the same observation for a later attempt if saving fails. */
  async function persist(): Promise<Status> {
    if (!pending || status !== ReceiptStatus.Pending) {
      return status;
    }
    try {
      await saveEvidence(file, directory, pending);
      status = await saved();
      if (status !== ReceiptStatus.Pending) {
        return status;
      }
      const command = { event: pending, expectedSequence: 0, deadline: performance.now() + 1000 };
      await store.append(command);
      status = await saved();
    } catch {
      // Retain the same record after disk or store failure; never report a successful send.
      status = ReceiptStatus.Pending;
    }
    return status;
  }
  /** Share an attempt with any caller already waiting for the same save. */
  function retry(): Promise<Status> {
    if (writing) {
      return writing;
    }
    writing = persist().finally(finished);
    return writing;
  }
  /** Allow a later attempt once this write has finished. */
  function finished() {
    writing = undefined;
  }
  return { observationId, capture, retry };
}

/** Verify the retained file and permit identity before resuming the save. */
export async function recoverEgressReceipt(store: EventStore, silo: string,
  directory: string, name: string)
{
  const file = join(directory, name);
  const details = await lstat(file);
  if (!details.isFile() || (details.mode & 0o777) !== 0o600) {
    throw new Error(receiptRefusalMessage);
  }
  const parsed = parseEventByType(await readEvidence(file));
  if (!parsed.success)
    throw new Error(receiptRefusalMessage);
  const saved = egressObservationSchema.parse(parsed.event.data);
  const permitId = saved.permitId;
  if (name !== `${egressObservationId(silo, permitId)}.jsonl` ||
      saved.requestId !== permitId || saved.channel !== 'command') {
    throw new Error(receiptRefusalMessage);
  }
  const binding = { requestId: permitId, permitId, channel: 'command' as const,
    host: saved.relay.host, port: saved.relay.port };
  return createEgressReceipt(store, silo, binding, directory);
}
