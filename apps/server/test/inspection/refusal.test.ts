/** @file Check refusal codes after Node copies an inspection error to another thread. */

import assert from 'node:assert/strict';

import { it } from 'vitest';

import { inspectionReason, InspectionRefusal } from '@opencrane/files-inspection/refusal';

/** Worker transfer keeps the standard cause even when the class-specific property disappears. */
function copiedReason()
{
  const refusal = new InspectionRefusal('macros');
  const copied = structuredClone(refusal);
  assert.equal(inspectionReason(copied), 'macros');
  assert.equal(copied.message, 'Unsafe Office document');
}

/** Virus detections come from the scanner. The document reader cannot report them. */
function unrelatedReasons()
{
  const scannerVerdict = 'infected';
  const otherCauses = [undefined, null, 'unsafe_name', { reason: 42 }, { reason: scannerVerdict }];
  for (const cause of otherCauses)
  {
    const failure = new Error('private document details', { cause });
    const copied = structuredClone(failure);
    assert.equal(inspectionReason(copied), 'invalid_file');
  }
}

it('reads a fixed inspection refusal from a copied worker error', copiedReason);
it('rejects missing, malformed and scanner-only reasons after transfer', unrelatedReasons);
