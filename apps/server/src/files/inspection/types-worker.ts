/** @file Receive one file from Server and send back its media type or a safe refusal. */

import { parentPort, workerData } from 'node:worker_threads';

import { z } from 'zod';

import { DocumentRefusal } from '@opencrane/events-files/names';
import { inspectFile } from '@opencrane/files-inspection/format';
import {
  InspectionRefusal, inspectionReason,
} from '@opencrane/files-inspection/refusal';

import { inspectionReady } from './inspection-messages.ts';

const inputSchema = z.object({ name: z.string(), bytes: z.instanceof(Uint8Array) });
const parent = parentPort;
if (!parent)
  throw new Error('Document inspection requires a worker thread');

parent.postMessage(inspectionReady);
const input = inputSchema.parse(workerData);
const budget = { bytes: 0, parts: 0 };
try {
  const bytes = Buffer.from(input.bytes);
  const mime = await inspectFile(input.name, bytes, budget, 0);
  parent.postMessage(mime);
} catch (error) {
  if (error instanceof InspectionRefusal)
    parent.postMessage(error);
  else
  {
    const reason = error instanceof Error ? inspectionReason(error) : DocumentRefusal.InvalidFile;
    parent.postMessage(new InspectionRefusal(reason));
  }
}
