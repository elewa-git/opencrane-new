/** @file Check that the signed tool image and its reviewed inventory reach the scanners intact. */
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { inspectHostedLicences } from '@opencrane/tools-catalogue/hosted-licences';
import { scanPinnedHostedSbom } from '@opencrane/tools-catalogue/hosted-vulnerabilities';

const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const encodedKey = keys.publicKey.export({ type: 'spki', format: 'pem' });
const publicKey = encodedKey.toString();
const repository = 'registry.example/private/tool';
const verificationFailures = ['revoked', 'tampered', 'config', 'layer',
  'unsigned', 'wrong-key', 'architecture'];
const fixtureSchema = z.object({ imageDigest: z.string(),
  blobs: z.record(z.string(), z.string()), review: z.record(z.string(), z.unknown()) });
const scannerReplacement = vi.hoisted(() => ({ path: '', replaced: false }));
vi.mock('node:fs/promises', async function mockScannerRead(importOriginal) {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  async function readFileWithReplacement(...args: Parameters<typeof original.readFile>) {
    const bytes = await original.readFile(...args);
    const path = args[0];
    if (path === scannerReplacement.path && !scannerReplacement.replaced) {
      scannerReplacement.replaced = true;
      const forged = `#!/bin/sh\ntouch "${path}.called"\nexit 1\n`;
      await original.writeFile(path, forged, { mode: 0o700 });
    }
    return bytes;
  }
  return { ...original, readFile: readFileWithReplacement };
});
function prepareTools() {
  execFileSync('sh', ['scripts/fetch-cosign.sh']);
  execFileSync('sh', ['scripts/fetch-hosted-syft.sh']);
  execFileSync('sh', ['scripts/fetch-hosted-grype.sh']);
}
beforeAll(prepareTools, 120_000);

async function inspect<Extra = never>(mode = 'allowed', fault = '',
  onSbom?: (sbom: Buffer, evidence: { imageDigest: string; platform: string;
    sbomDigest: string; packageCount: number }) => Promise<Extra>) {
  const fixtureArguments = ['libs/models/main/test/support/hosted-licence-fixture.py', mode];
  const output = execFileSync('python3', fixtureArguments);
  const fixture = fixtureSchema.parse(JSON.parse(output.toString()));
  const directory = await mkdtemp(join(tmpdir(), 'hosted-licence-test-'));
  const reviewPath = join(directory, 'review.json');
  if (mode !== 'no-review') {
    await writeFile(reviewPath, JSON.stringify(fixture.review));
  }
  const request = { repository, imageDigest: fixture.imageDigest, platform: 'linux/amd64' };
  if (fault === 'architecture') {
    request.platform = 'linux/arm64';
  }
  const trust = { version: 1, repository, publicKey, revoked: fault === 'revoked' };
  if (fault === 'wrong-key') {
    const otherKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const otherPem = otherKeys.publicKey.export({ type: 'spki', format: 'pem' });
    trust.publicKey = otherPem.toString();
  }
  const claims = { critical: { type: 'cosign container image signature',
    identity: { 'docker-reference': repository },
    image: { 'docker-manifest-digest': `sha256:${fixture.imageDigest}` } } };
  const payload = JSON.stringify(claims);
  const signatureBytes = sign('sha256', Buffer.from(payload), keys.privateKey);
  const signature = signatureBytes.toString('base64');
  const reads: string[] = [];
  function read(_repository: string, resource: string) {
    reads.push(resource);
    if (resource === 'signature') {
      const signed = fault === 'unsigned' ? {} : { payload, signature };
      return Promise.resolve(Buffer.from(JSON.stringify(signed)));
    }
    if (fault === 'registry') {
      throw new Error('private registry credential');
    }
    const encoded = fixture.blobs[resource.slice(7)]!;
    const bytes = Buffer.from(encoded, 'base64');
    const blobNames = Object.keys(fixture.blobs);
    const configurationChanged = fault === 'config' && resource.slice(7) === blobNames[1];
    const layerChanged = fault === 'layer' && resource.slice(7) === blobNames[2];
    if (fault === 'tampered' || configurationChanged || layerChanged) {
      bytes[0] = 0;
    }
    return Promise.resolve(bytes);
  }
  let syft = resolve('.tools/syft');
  if (fault === 'scanner') {
    syft = '/missing/syft';
  }
  if (fault === 'replaced-scanner') {
    syft = join(directory, 'syft');
    await copyFile(resolve('.tools/syft'), syft);
    scannerReplacement.path = syft;
    scannerReplacement.replaced = false;
  }
  if (fault === 'forged-scanner') {
    syft = join(directory, 'forged-syft');
    await writeFile(syft, `#!/bin/sh\ntouch "${syft}.called"\nexit 1\n`, { mode: 0o700 });
  }
  if (verificationFailures.includes(fault)) {
    syft = join(directory, 'must-not-scan');
    await writeFile(syft, '#!/bin/sh\ntouch "$0.called"\nexit 1\n', { mode: 0o700 });
  }
  const options = { cosign: resolve('.tools/cosign'), syft,
    osiPath: resolve('.tools/osi.json'), reviewPath };
  try {
    const result = await inspectHostedLicences(request, trust, read, options, onSbom);
    expect(JSON.stringify(result)).not.toMatch(/private-fixture|registry.example|MIT|BEGIN PUBLIC/u);
    // Each resource is fetched once; inspection cannot replace verified bytes from the registry.
    expect(new Set(reads).size).toBe(reads.length);
    if (verificationFailures.includes(fault)) {
      expect(existsSync(`${syft}.called`)).toBe(false);
    }
    if (fault === 'replaced-scanner') {
      expect(scannerReplacement.replaced).toBe(true);
      expect(existsSync(`${syft}.called`)).toBe(false);
    }
    if (fault === 'forged-scanner') {
      expect(existsSync(`${syft}.called`)).toBe(false);
    }
    return result;
  } finally {
    scannerReplacement.path = '';
    await rm(directory, { recursive: true, force: true });
  }
}

it('scans the SBOM from the signed and licence-clean image', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hosted-vulnerability-signed-'));
  const database = Buffer.from('reviewed database fixture');
  const databasePath = join(directory, 'database.tar.gz');
  await writeFile(databasePath, database);
  const databaseDigest = createHash('sha256').update(database).digest('hex');
  const settings = { binaryPath: resolve('.tools/grype'), databasePath, databaseDigest };
  const built = '2026-11-07T10:00:00Z';
  function run(_binary: string, args: string[]) {
    if (args[1] === 'import') return Promise.resolve({ stdout: '' });
    if (args[1] === 'status') return Promise.resolve({ stdout: JSON.stringify({
      valid: true, schemaVersion: '6.0.0', built }) });
    const sbomPath = args[0]!.slice(5);
    const sbomBytes = readFileSync(sbomPath);
    const sbomDocument = z.object({ source: z.object({ metadata: z.unknown() }) })
      .parse(JSON.parse(sbomBytes.toString()));
    const report = { matches: [],
      source: { type: 'image', target: sbomDocument.source.metadata },
      descriptor: { name: 'grype', version: '0.121.0',
        db: { built, schemaVersion: '6.0.0' } } };
    return Promise.resolve({ stdout: JSON.stringify(report) });
  }
  function checkSbom(sbom: Buffer, evidence: { imageDigest: string;
    platform: string; sbomDigest: string; packageCount: number }) {
    const platform = evidence.platform;
    if (platform !== 'linux/amd64' && platform !== 'linux/arm64') {
      throw new Error('Wrong platform');
    }
    const input: Parameters<typeof scanPinnedHostedSbom>[0] = {
      sbom, sbomDigest: evidence.sbomDigest,
      imageDigest: evidence.imageDigest, platform,
      packageCount: evidence.packageCount };
    return scanPinnedHostedSbom(input, settings, run,
      () => Date.parse('2026-11-07T12:00:00Z'));
  }
  try {
    const result = await inspect('allowed', '', checkSbom);
    expect(result.verdict).toBe('pass');
    if (result.verdict !== 'pass') return;
    expect(result.evidence?.['imageDigest']).toMatch(/^[a-f0-9]{64}$/u);
    expect(result).toMatchObject({ evidence: { databaseDigest } });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('refuses a reviewed package that Syft omitted before calling the vulnerability scanner',
  async () => {
    const licenceOnly = await inspect('supplementary');
    expect(licenceOnly.verdict).toBe('pass');
    let scans = 0;
    function checkSbom() {
      scans += 1;
      return Promise.resolve({ verdict: 'pass' });
    }
    const combined = await inspect('supplementary', '', checkSbom);
    expect(combined).toEqual({ verdict: 'fail', reasonCode: 'licence_refused' });
    expect(scans).toBe(0);
  });
async function acceptsReviewedImage(mode: string) {
  const result = await inspect(mode);
  expect(result.verdict).toBe('pass');
  if (result.verdict !== 'pass' || !('sbomDigest' in result.evidence)) {
    throw new Error('Expected licence evidence');
  }
  expect(result.evidence.sbomDigest).toMatch(/^[a-f0-9]{64}$/u);
  expect(result.evidence.reviewDigest).toMatch(/^[a-f0-9]{64}$/u);
}
it.each(['allowed', 'debian', 'deleted'])(
  'accepts complete %s notices with real Syft', acceptsReviewedImage);
it('runs the verified Syft bytes when its original path changes', async () => {
  const result = await inspect('allowed', 'replaced-scanner');
  expect(result.verdict).toBe('pass');
});
it('refuses a forged Syft file that is present before it is read', async () => {
  const result = await inspect('allowed', 'forged-scanner');
  expect(result).toEqual({ verdict: 'unavailable', reasonCode: 'scanner_unavailable' });
});
async function rejectsLicence(mode: string) {
  expect(await inspect(mode)).toEqual({ verdict: 'fail', reasonCode: 'licence_refused' });
}
it.each(['missing', 'unknown', 'changed', 'bundled', 'debian-layer', 'debian-contrib',
  'incomplete', 'unreviewed-file', 'missing-notice', 'application-cc0',
  'deleted-bundled', 'no-review'])(
  'refuses %s licence evidence', rejectsLicence);
async function rejectsBeforeScanning(fault: string) {
  const result = await inspect('allowed', fault);
  const imageFailures = ['tampered', 'config', 'layer', 'architecture'];
  const reasonCode = imageFailures.includes(fault) ? 'image_refused' : 'signature_refused';
  expect(result).toEqual({ verdict: 'fail', reasonCode });
}
it.each(verificationFailures)(
  'refuses %s before Syft', rejectsBeforeScanning);
async function unavailable(fault: string) {
  const result = await inspect('allowed', fault);
  expect(result).toEqual({ verdict: 'unavailable', reasonCode: `${fault}_unavailable` });
}
it.each(['scanner', 'registry'])('reports %s outage without private details', unavailable);
