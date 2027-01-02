/** @file Keep wire examples independent from the choices used by the Memory stores. */
import { assert, it } from 'vitest';

import {
  memoryCorrectionResultSchema,
  memoryForgetResultSchema,
  memorySaveResultSchema,
} from '../src/receipts.ts';

const uncertain = 'unknown';
const conflict = 'conflict';
const accepted = 'accepted';
const correct = 'correct';
const forget = 'forget';
const corrected = 'completed';
const forgotten = 'forgotten';
const revision = { scopeId: 'mine', memoryId: 'fact', revision: 2 };
const timestamp = '2026-10-20T10:00:00Z';

/** A lost reply offers only a status check for all three operations. */
function checkUncertain()
{
  const message = { outcome: uncertain };
  const save = memorySaveResultSchema.parse(message);
  const edit = memoryCorrectionResultSchema.parse(message);
  const removal = memoryForgetResultSchema.parse(message);
  assert.deepEqual(save, message);
  assert.deepEqual(edit, message);
  assert.deepEqual(removal, message);
}

/** Only changes to existing facts depend on a revision the member has reviewed. */
function checkConflict()
{
  const message = { outcome: conflict };
  const save = memorySaveResultSchema.safeParse(message);
  const edit = memoryCorrectionResultSchema.parse(message);
  const removal = memoryForgetResultSchema.parse(message);
  assert.isFalse(save.success);
  assert.deepEqual(edit, message);
  assert.deepEqual(removal, message);
}

/** The status for cleaning up a correction cannot confirm the removal of a fact. */
function checkCleanup()
{
  const receipt = { ...revision, outcome: accepted } as const;
  const edit = {
    ...receipt, operation: correct, cleanupStatus: corrected, acceptedAt: timestamp,
  } as const;
  const removal = {
    ...receipt, operation: forget, cleanupStatus: forgotten, forgottenAt: timestamp, hidden: true,
  } as const;
  const badEdit = { ...edit, cleanupStatus: forgotten };
  const badRemoval = { ...removal, cleanupStatus: corrected };
  const checkedEdit = memoryCorrectionResultSchema.parse(edit);
  const checkedRemoval = memoryForgetResultSchema.parse(removal);
  const refusedEdit = memoryCorrectionResultSchema.safeParse(badEdit);
  const refusedRemoval = memoryForgetResultSchema.safeParse(badRemoval);
  assert.deepEqual(checkedEdit, edit);
  assert.deepEqual(checkedRemoval, removal);
  assert.isFalse(refusedEdit.success);
  assert.isFalse(refusedRemoval.success);
}

it('keeps a lost reply unconfirmed for each operation', checkUncertain);
it('recognises a conflict only for an existing fact', checkConflict);
it('distinguishes a corrected fact from a completed removal', checkCleanup);
