/** @file Pin the two file receipts and the boundary on files reported by an assistant. */
import assert from 'node:assert/strict';

import { it } from 'vitest';

import {
  artifactListSchema, fileDeliveredDataSchema, fileRejectedDataSchema, fileUploadedDataSchema,
} from '../src/file-events.ts';

const sha256 = 'a'.repeat(64);
const file = {
  conversationId: 'room', fileId: 'report', uploadedBy: 'alice', name: 'report.txt',
  size: 25, sha256,
};
const outdated = 'outdated';
const infected = 'infected';
const excess = 'too_many_parts';
const saved = 'saved';
const preserved = 'kept_existing';

/** An old scan list can cause a warning on a stored upload, while a refusal stores no bytes. */
function checksScanRecords()
{
  const stored = { ...file, mime: 'text/plain', objectKey: 'room/report', scanWarning: outdated };
  const rejected = { ...file, reason: infected };
  assert.deepEqual(fileUploadedDataSchema.parse(stored), stored);
  assert.deepEqual(fileRejectedDataSchema.parse(rejected), rejected);
  const refusedWithStorage = { ...rejected, objectKey: stored.objectKey };
  const leakedStorage = fileRejectedDataSchema.safeParse(refusedWithStorage);
  assert.equal(leakedStorage.success, false);
  const wrongWarning = { ...stored, scanWarning: infected };
  const invalidWarning = fileUploadedDataSchema.safeParse(wrongWarning);
  assert.equal(invalidWarning.success, false);
}

/** Preserve old acknowledgements alongside receipts that distinguish existing copies. */
function checksDeliveryOutcomes()
{
  const receipt = { conversationId: 'room', fileId: 'report', computerId: 'desktop', sha256 };
  assert.deepEqual(fileDeliveredDataSchema.parse(receipt), receipt);
  for (const outcome of [saved, preserved])
  {
    const acknowledgement = { ...receipt, outcome };
    assert.deepEqual(fileDeliveredDataSchema.parse(acknowledgement), acknowledgement);
  }
  const failedScan = { ...receipt, outcome: infected };
  const unsupported = fileDeliveredDataSchema.safeParse(failedScan);
  assert.equal(unsupported.success, false);
}

/** Only a refusal can follow the sixteenth reported file. */
function checksPublicationLimit()
{
  const published = { id: sha256, name: file.name, size: file.size, sha256 };
  const rejected = { id: sha256, reason: excess };
  const full = new Array<typeof published>(16);
  full.fill(published);
  const withRefusal = [...full, rejected];
  assert.deepEqual(artifactListSchema.parse(withRefusal), withRefusal);
  const extraFile = artifactListSchema.safeParse([...full, published]);
  const secondRefusal = artifactListSchema.safeParse([...withRefusal, rejected]);
  assert.equal(extraFile.success, false);
  assert.equal(secondRefusal.success, false);
}

it('keeps scan warnings separate from refused files', checksScanRecords);
it('reads earlier receipts and both delivery outcomes', checksDeliveryOutcomes);
it('accepts only a final refusal after sixteen files', checksPublicationLimit);
