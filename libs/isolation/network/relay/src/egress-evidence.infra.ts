/** @file Keep the local copy of a relay's close record until the event log has it. */
import { randomUUID } from 'node:crypto';
import { link, open, unlink, type FileHandle } from 'node:fs/promises';
import { isIP } from 'node:net';

import { z } from 'zod';

import {
  egressObservationId, egressObservationSchema, egressObserved,
} from '@opencrane/events-egress/observations';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { parseEventByType } from '@opencrane/events/parse';
import { isPublicAddress } from '@opencrane/isolation-network-addresses';

import { receiptRefusalMessage, type Binding } from './models/egress-receipt.model.ts';

/** Recognise a file that does not exist, which means that no copy was kept. */
const missing = z.object({ code: z.literal('ENOENT') });

/** Accept any JSON here. The event rules check the record itself. */
const savedJson = z.json();

// Keep one bounded JSONL record per relay. This file is evidence, never permission to connect.
/** Read the retained close record within the file size limit. */
export async function readEvidence(file: string): Promise<z.core.util.JSONType | undefined>
{
  let handle: FileHandle | undefined;
  try {
    handle = await open(file, 'r');
    const details = await handle.stat();
    if (details.size > 4096) {
      throw new Error(receiptRefusalMessage);
    }
    const bytes = await handle.readFile('utf8');
    return savedJson.parse(JSON.parse(bytes));
  } catch (error) {
    if (missing.safeParse(error).success) {
      return undefined;
    }
    // Hide filesystem paths and untrusted evidence from callers.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(receiptRefusalMessage);
  } finally {
    await handle?.close();
  }
}

/** Name the system error for a link whose target name is taken. */
const fileExists = 'EEXIST';

/** Recognise the error from linking to a file that is already there. */
const alreadySaved = z.object({ code: z.literal(fileExists) });

/** Keep a copy of the observation until the event store can confirm the save. */
export async function saveEvidence(file: string, directory: string, event: EventEnvelope)
{
  const bytes = `${JSON.stringify(event)}\n`;
  if (Buffer.byteLength(bytes) > 4096) {
    throw new Error(receiptRefusalMessage);
  }
  const temporary = `${file}.${randomUUID()}.pending`;
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    try {
      await link(temporary, file);
    } catch (error) {
      const exists = alreadySaved.safeParse(error);
      if (!exists.success) {
        throw error;
      }
      const original = await readEvidence(file);
      if (JSON.stringify(original) !== JSON.stringify(event)) {
        throw new Error(receiptRefusalMessage, { cause: error });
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

/** Stand in for a missing address so that it can never pass the public address check. */
const noAddress = '';

/** Refuse evidence recorded for a different installation, permit or destination. */
export function checkedEvidence(raw: z.core.util.JSONType | EventEnvelope, silo: string, binding: Binding,
  destinationDigest: string)
{
  const observationId = egressObservationId(silo, binding.permitId);
  const parsed = parseEventByType(raw);
  if (!parsed.success) {
    throw new Error(receiptRefusalMessage);
  }
  const event = parsed.event;
  const observation = egressObservationSchema.safeParse(event.data);
  if (!observation.success) {
    throw new Error(receiptRefusalMessage);
  }
  const data = observation.data;
  const record = data.relay;
  const recorded = record.address ?? noAddress;
  const address = { address: recorded, family: isIP(recorded) };
  if (event.type !== egressObserved || event.silo !== silo || event.id !== observationId ||
      data.requestId !== binding.requestId || data.channel !== binding.channel ||
      data.destinationDigest !== destinationDigest || record.host !== binding.host ||
      record.port !== binding.port || (record.address !== null && !isPublicAddress(address))) {
    throw new Error(receiptRefusalMessage);
  }
  return event;
}
