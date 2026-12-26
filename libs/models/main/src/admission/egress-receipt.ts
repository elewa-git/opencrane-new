import { sha256HexOfJson } from '@opencrane/events-digest';
import { randomUUID } from 'node:crypto';
import { link, lstat, open, unlink } from 'node:fs/promises';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import {
  egressCloseSchema,
  egressObservationId,
  egressObservationSchema,
} from '@opencrane/events-egress/observations';
import { egressDestinationSchema } from '@opencrane/events-egress';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { isPublicAddress } from '@opencrane/isolation/network/address-policy';

type Binding = { requestId: string; permitId: string; channel: 'command' | 'desktop';
  host: string; port: number };
type Status = 'pending' | 'saved' | 'refused';
const missing = z.object({ code: z.literal('ENOENT') });

// Keep one bounded JSONL record per relay. This file is evidence, never permission to connect.
/** Read the retained close record within the file size limit. */
async function readEvidence(file: string): Promise<unknown> {
  let handle;
  try {
    handle = await open(file, 'r');
    const details = await handle.stat();
    if (details.size > 4096) {
      throw new Error('egress_receipt_refused');
    }
    const bytes = await handle.readFile('utf8');
    return JSON.parse(bytes) as unknown;
  } catch (error) {
    if (missing.safeParse(error).success) {
      return undefined;
    }
    // Hide filesystem paths and untrusted evidence from callers.
    // eslint-disable-next-line preserve-caught-error
    throw new Error('egress_receipt_refused');
  } finally {
    await handle?.close();
  }
}
/** Keep a copy of the observation until the event store can confirm the save. */
async function saveEvidence(file: string, directory: string, event: EventEnvelope) {
  const bytes = `${JSON.stringify(event)}\n`;
  if (Buffer.byteLength(bytes) > 4096) {
    throw new Error('egress_receipt_refused');
  }
  const temporary = `${file}.${randomUUID()}.pending`;
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    try {
      await link(temporary, file);
    } catch (error) {
      const exists = z.object({ code: z.literal('EEXIST') }).safeParse(error);
      if (!exists.success) {
        throw error;
      }
      const original = await readEvidence(file);
      if (JSON.stringify(original) !== JSON.stringify(event)) {
        throw new Error('egress_receipt_refused', { cause: error });
      }
    }
  } finally {
    await handle.close();
    await unlink(temporary);
  }
  const parent = await open(directory, 'r');
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}

/** Refuse evidence recorded for a different installation, permit or destination. */
function checkedEvidence(raw: unknown, silo: string, binding: Binding,
  destinationDigest: string) {
  const observationId = egressObservationId(silo, binding.permitId);
  const parsed = parseEventByType(raw);
  if (!parsed.success) {
    throw new Error('egress_receipt_refused');
  }
  const event = parsed.event;
  const observation = egressObservationSchema.safeParse(event.data);
  if (!observation.success) {
    throw new Error('egress_receipt_refused');
  }
  const data = observation.data;
  const record = data.relay;
  const address = { address: record.address ?? '', family: isIP(record.address ?? '') };
  if (event.type !== 'egress.observed' || event.silo !== silo || event.id !== observationId ||
      data.requestId !== binding.requestId || data.channel !== binding.channel ||
      data.destinationDigest !== destinationDigest || record.host !== binding.host ||
      record.port !== binding.port || (record.address !== null && !isPublicAddress(address))) {
    throw new Error('egress_receipt_refused');
  }
  return event;
}

/** Prepare one observation for a relay and check any copy left by a restart. */
export async function createEgressReceipt(store: Pick<EventStore, 'append' | 'readStream'>,
  silo: string, requested: Binding, directory: string) {
  const requestedDestination = { host: requested.host, port: requested.port };
  const destination = egressDestinationSchema.parse(requestedDestination);
  const binding = { ...requested, ...destination };
  const observationId = egressObservationId(silo, binding.permitId);
  const subject = `egress-${binding.requestId}`;
  const file = join(directory, `${observationId}.jsonl`);
  const destinationDigest = sha256HexOfJson([binding.host, binding.port]);
  let pending: EventEnvelope | undefined;
  let status: Status = 'pending';
  let writing: Promise<Status> | undefined;

  const retained = await readEvidence(file);
  if (retained !== undefined) {
    pending = checkedEvidence(retained, silo, binding, destinationDigest);
  }

  /** Capture the relay outcome without claiming delivery to a remote application. */
  function capture(raw: unknown) {
    try {
      const relay = egressCloseSchema.parse(raw);
      let outcome: 'unknown' | 'error' = 'unknown';
      if (relay.reason === 'failed' || relay.reason === 'refused') {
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
        return 'refused' as const;
      }
      return 'saved' as const;
    }
    return 'pending' as const;
  }
  /** Keep the same observation for a later attempt if saving fails. */
  async function persist(): Promise<Status> {
    if (!pending || status !== 'pending') {
      return status;
    }
    try {
      await saveEvidence(file, directory, pending);
      status = await saved();
      if (status !== 'pending') {
        return status;
      }
      const command = { event: pending, expectedSequence: 0, deadline: performance.now() + 1000 };
      await store.append(command);
      status = await saved();
    } catch {
      // Retain the same record after disk or store failure; never report a successful send.
      status = 'pending';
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
  directory: string, name: string) {
  const file = join(directory, name);
  const details = await lstat(file);
  if (!details.isFile() || (details.mode & 0o777) !== 0o600) {
    throw new Error('egress_receipt_refused');
  }
  const parsed = parseEventByType(await readEvidence(file));
  if (!parsed.success) throw new Error('egress_receipt_refused');
  const saved = egressObservationSchema.parse(parsed.event.data);
  const permitId = saved.permitId;
  if (name !== `${egressObservationId(silo, permitId)}.jsonl` ||
      saved.requestId !== permitId || saved.channel !== 'command') {
    throw new Error('egress_receipt_refused');
  }
  const binding = { requestId: permitId, permitId, channel: 'command' as const,
    host: saved.relay.host, port: saved.relay.port };
  return createEgressReceipt(store, silo, binding, directory);
}
