/** @file Check the public registry names and the image receipts that earlier workers can save. */
import { assert, it } from 'vitest';

import { getEventDefinition } from '@opencrane/events/event-lookup';
import { handlerSubscriptions } from '@opencrane/events/handlers';
import {
  hostedImageCheckedSchema,
  hostedImageCheckRequestedSchema,
  hostedImageScanClaimedSchema,
} from '@opencrane/events/hosted-image';

// These examples intentionally use the values written by a deployed worker.
const imageRecord = {
  Registered: 'mcp.server_registered',
  Requested: 'mcp.image_check_requested',
  Claimed: 'mcp.image_scan_claimed',
  Checked: 'mcp.image_checked',
} as const;
const verdict = {
  Approved: 'pass',
  Refused: 'fail',
  Unavailable: 'unavailable',
  Skipped: 'not_run',
  Invalid: 'invalid-example',
} as const;
const imageDigest = 'f'.repeat(64);
const image = { serverId: 'example', attemptId: 2, imageDigest, platform: 'linux/amd64' } as const;
const dated = {
  checkedAt: '2026-10-15T00:00:00.000Z',
  expiresAt: '2026-10-15T00:02:00.000Z',
  engineVersion: '1',
};
const successful = { ...dated, reportDigest: imageDigest, verdict: verdict.Approved };
const failed = { ...successful, verdict: verdict.Refused, reasonCodes: ['licence_refused'] };
const unavailable = { ...dated, verdict: verdict.Unavailable };
const skipped = { verdict: verdict.Skipped };
const scanned = {
  ...successful, databaseDigest: imageDigest, databaseUpdatedAt: dated.checkedAt,
};

function registryEntries()
{
  const request = getEventDefinition(imageRecord.Requested);
  const claim = getEventDefinition(imageRecord.Claimed);
  const result = getEventDefinition(imageRecord.Checked);
  assert.strictEqual(request?.dataSchema, hostedImageCheckRequestedSchema);
  assert.strictEqual(claim?.dataSchema, hostedImageScanClaimedSchema);
  assert.strictEqual(result?.dataSchema, hostedImageCheckedSchema);
  const scheduled = handlerSubscriptions['check-hosted-image'];
  assert.deepEqual(scheduled, [imageRecord.Registered, imageRecord.Requested]);
}
it('routes a registration or retry to the image job with the original event schemas', registryEntries);

function acceptedReceipts()
{
  const checks = {
    signature: successful, licence: successful, vulnerability: scanned, malware: scanned,
  };
  const result = { ...image, checks };
  assert.deepEqual(hostedImageCheckedSchema.parse(result), result);
  const pending = { ...image, checks: { ...checks, signature: unavailable } };
  assert.deepEqual(hostedImageCheckedSchema.parse(pending), pending);
  const refused = { ...image, checks: { ...checks, licence: failed, vulnerability: skipped } };
  assert.deepEqual(hostedImageCheckedSchema.parse(refused), refused);
  const skippedFirst = { ...image, checks: { ...checks, signature: skipped, licence: failed } };
  assert.deepEqual(hostedImageCheckedSchema.parse(skippedFirst), skippedFirst);
}
it('retains pass, unavailable, failed and skipped results on the wire', acceptedReceipts);

function invalidReceipts()
{
  const checks = {
    signature: successful, licence: successful, vulnerability: scanned, malware: scanned,
  };
  const noFailure = { ...image, checks: { ...checks, vulnerability: skipped } };
  const noDatabase = { ...image, checks: { ...checks, vulnerability: successful } };
  const wrong = { ...successful, verdict: verdict.Invalid };
  const wrongVerdict = { ...image, checks: { ...checks, licence: wrong } };
  for (const invalid of [noFailure, noDatabase, wrongVerdict])
  {
    const parsed = hostedImageCheckedSchema.safeParse(invalid);
    assert.isFalse(parsed.success);
  }
}
it('requires a failure for skipped work, a database on scans and a known verdict', invalidReceipts);
