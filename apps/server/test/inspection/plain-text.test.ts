/** @file Check large text attachments in the real inspection worker with its normal heap limit. */

import assert from 'node:assert/strict';
import { it } from 'vitest';

import { inspectFile } from '../../src/files/inspection/inspect-file.ts';

// Exercise the full 20 MiB accepted by file submission.
const reportBytes = 20 * 1024 * 1024;

/** Permit line endings, tabs and non-ASCII text throughout a large report. */
async function acceptsLargeReport()
{
  const report = Buffer.alloc(reportBytes, 'a');
  report.write('Résumé\r\n\t📄');
  assert.equal(await inspectFile('report.txt', report), 'text/plain');
}

/** Check the last character and require a content refusal even when the prefix is clean. */
async function refusesTrailingControl()
{
  const report = Buffer.alloc(reportBytes, 'a');
  report[report.length - 1] = 0;
  const refusal = { message: 'Unsupported file type' };
  await assert.rejects(inspectFile('report.txt', report), refusal);
}

it('accepts a large text report with permitted whitespace and Unicode', acceptsLargeReport);
it('rejects a control character at the end of a large text report', refusesTrailingControl);
