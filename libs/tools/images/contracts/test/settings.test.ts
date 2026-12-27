/** @file Keep scanner file formats independent from the worker that reads the files. */
import { assert, it } from 'vitest';

import {
  attemptSchema, configurationSchema, databaseLifetimeMs, manifestSchema,
} from '../src/settings.ts';

function checksScannerDatabaseAge()
{
  const dayMs = 86_400_000;
  assert.equal(databaseLifetimeMs, dayMs);
}
it('limits scanner database evidence to one day', checksScannerDatabaseAge);

const digest = 'a'.repeat(64);
const blob = `sha256:${digest}`;
const layerFormat = 'application/octet-stream';
const layer = { digest: blob, mediaType: layerFormat, size: 0 };
const attempt = {
  silo: 'north', serverId: 'local', imageDigest: digest, attemptId: 1, platform: 'linux/amd64',
};
const settings = {
  silo: 'north', bundleDirectory: '/images',
  trust: { version: 1, repository: 'example.org/registry', publicKey: 'public', revoked: false },
  scanner: {
    url: 'https://scanner/scan/image-part', caFile: 'ca', privateKeyPath: 'key',
    issuer: 'scanner', imageDigest: blob, manifestDigest: blob,
  },
  tools: {
    cosign: 'cosign', syft: 'syft', osiPath: 'osi', reviewPath: 'review', binaryPath: 'grype',
    databasePath: 'db', databaseDigest: digest,
  },
};

function currentAttempt()
{
  const saved = { ...attempt, internalNote: 'not for the scanner' };
  const parsed = attemptSchema.parse(saved);
  assert.deepEqual(parsed, attempt);
  const arm = { ...attempt, platform: 'linux/arm64' };
  assert.isTrue(attemptSchema.safeParse(arm).success);
  const other = { ...attempt, platform: 'other' };
  assert.isFalse(attemptSchema.safeParse(other).success);
  for (const attemptId of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
  {
    const invalid = { ...attempt, attemptId };
    assert.isFalse(attemptSchema.safeParse(invalid).success);
  }
}
it('checks the platform and attempt number and strips unrelated fields', currentAttempt);

function imageDigests()
{
  const invalidDigests = ['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64), blob];
  for (const imageDigest of invalidDigests)
  {
    const invalid = { ...attempt, imageDigest };
    assert.isFalse(attemptSchema.safeParse(invalid).success);
  }
  const missingPrefix = { ...settings.scanner, imageDigest: digest };
  const invalid = { ...settings, scanner: missingPrefix };
  assert.isFalse(configurationSchema.safeParse(invalid).success);
}
it('distinguishes the saved digest from the prefixed scanner digest', imageDigests);

function trustedSettings()
{
  const parsed = configurationSchema.parse(settings);
  assert.deepEqual(parsed, settings);
  const revoked = { ...settings.trust, revoked: true };
  const expired = { ...settings.trust, version: 0 };
  const missing = { ...settings.trust, publicKey: '' };
  for (const trust of [revoked, expired, missing])
  {
    const invalid = { ...settings, trust };
    assert.isFalse(configurationSchema.safeParse(invalid).success);
  }
}
it('requires a current publisher and non-empty key', trustedSettings);

function layerCounts()
{
  for (const count of [0, 1, 64, 65])
  {
    const layers = Array<typeof layer>(count);
    layers.fill(layer);
    const descriptor = { layers };
    const result = manifestSchema.safeParse(descriptor);
    assert.equal(result.success, count === 1 || count === 64);
  }
}
it('accepts one through sixty-four image layers', layerCounts);

function layerSizes()
{
  for (const size of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1])
  {
    const invalid = { layers: [{ ...layer, size }] };
    assert.isFalse(manifestSchema.safeParse(invalid).success);
  }
}
it('refuses a negative, fractional or unsafe byte count', layerSizes);
