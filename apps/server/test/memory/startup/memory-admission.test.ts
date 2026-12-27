/** @file Keep private Memory disabled when the evidence for a required journey is missing. */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { z } from 'zod';

import { memoryAdmission } from '@opencrane/conversations-sessions-context/memory-admission';

const successful = 'PASS';
const result = z.optional(z.string());
const checkSchema = z.object({ result });
const namedChecks = z.record(z.string(), checkSchema);
const evidenceSchema = z.object({
  result,
  checks: z.optional(namedChecks),
});

/** Require at least one check and a passing result for the entire journey. */
function qualificationPassed(receiptPath: URL): boolean
{
  if (!existsSync(receiptPath))
    return false;

  const receiptText = readFileSync(receiptPath, 'utf8');
  const receipt = evidenceSchema.parse(JSON.parse(receiptText));
  const checks = Object.values(receipt.checks ?? {});
  /** Treat a missing check result as a failure. */
  function passed(check: z.infer<typeof checkSchema>): boolean
  {
    return check.result === successful;
  }

  return receipt.result === successful && checks.length > 0 && checks.every(passed);
}

/** Keep the feature off if either journey has yet to pass. */
function requiresBothQualifications()
{
  const privateTurnPassed = qualificationPassed(
    new URL('../../../../../docs/process/evidence/p4-14/private-turns.json', import.meta.url),
  );
  const privateMemoryPassed = qualificationPassed(
    new URL('../../../../../docs/process/evidence/p4-15/private-memory.json', import.meta.url),
  );

  if (!privateTurnPassed || !privateMemoryPassed) {
    assert.equal(memoryAdmission.state, 'disabled');
  }
}

it('keeps private memory disabled until both private memory qualifications pass',
  requiresBothQualifications);
