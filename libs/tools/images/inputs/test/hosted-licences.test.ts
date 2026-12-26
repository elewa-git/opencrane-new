/** @file Check that the signed tool image and its reviewed inventory reach the scanners intact. */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, it, vi } from 'vitest';
import { z } from 'zod';
import { inspectHostedLicences } from '@opencrane/tools-images-licences';
import { scanPinnedHostedSbom } from '@opencrane/tools-images-vulnerabilities';

const execute = promisify(execFile);

// Keep independent examples of the registry, Syft and Grype wire formats.
const publicKeyEncoding = 'spki';
const signatureName = 'cosign container image signature';
const signatureResource = 'signature';
const scannerSource = 'image';
const importDatabase = 'import';
const checkDatabase = 'status';
const accepted = 'pass';
const imageRefused = 'image_refused';
const signatureRefused = 'signature_refused';
const amd64 = 'linux/amd64';
const arm64 = 'linux/arm64';
const allowedReview = 'allowed';
const missingReview = 'no-review';
const faultExample = {
  None: '',
  Architecture: 'architecture',
  Revoked: 'revoked',
  Key: 'wrong-key',
  Unsigned: 'unsigned',
  Registry: 'registry',
  Config: 'config',
  Layer: 'layer',
  Tampered: 'tampered',
  Scanner: 'scanner',
  Replaced: 'replaced-scanner',
  Forged: 'forged-scanner',
} as const;
type InventoryCheck = NonNullable<Parameters<typeof inspectHostedLicences>[4]>;
type InventoryEvidence = Parameters<InventoryCheck>[1];
type ScanInventory<Reply> = (sbom: Buffer, evidence: InventoryEvidence) => Promise<Reply>;

const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const encodedKey = keys.publicKey.export({ type: publicKeyEncoding, format: 'pem' });
const publicKey = encodedKey.toString();
const repository = 'registry.example/private/tool';
const verificationFailures = ['revoked', 'tampered', 'config', 'layer',
  'unsigned', 'wrong-key', 'architecture'];
const fixtureSchema = z.object({ imageDigest: z.string(),
  blobs: z.record(z.string(), z.string()), review: z.record(z.string(), z.json()) });
const scannerReplacement = vi.hoisted(function scannerChange()
{
  return { path: '', replaced: false };
});
vi.mock('node:fs/promises', async function mockScannerRead(importOriginal)
{
  const original = await importOriginal<typeof import('node:fs/promises')>();
  async function readFileWithReplacement(...args: Parameters<typeof original.readFile>)
  {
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
function prepareTools()
{
  execFileSync('sh', ['scripts/fetch-cosign.sh']);
  execFileSync('sh', ['scripts/fetch-hosted-syft.sh']);
  execFileSync('sh', ['scripts/fetch-hosted-grype.sh']);
}
beforeAll(prepareTools, 120_000);

async function inspect<Extra = never>(
  mode = allowedReview,
  fault: string = faultExample.None,
  onSbom?: ScanInventory<Extra>,
)
{
  const fixtureArguments = ['libs/tools/images/licences/test/hosted-licence-fixture.py', mode];
  const output = execFileSync('python3', fixtureArguments);
  const fixture = fixtureSchema.parse(JSON.parse(output.toString()));
  const directory = await mkdtemp(join(tmpdir(), 'hosted-licence-test-'));
  const reviewPath = join(directory, 'review.json');
  if (mode !== missingReview) {
    await writeFile(reviewPath, JSON.stringify(fixture.review));
  }
  const request = { repository, imageDigest: fixture.imageDigest, platform: 'linux/amd64' };
  if (fault === faultExample.Architecture) {
    request.platform = 'linux/arm64';
  }
  const trust = { version: 1, repository, publicKey, revoked: fault === faultExample.Revoked };
  if (fault === faultExample.Key) {
    const otherKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const otherPem = otherKeys.publicKey.export({ type: publicKeyEncoding, format: 'pem' });
    trust.publicKey = otherPem.toString();
  }
  const claims = { critical: { type: signatureName,
    identity: { 'docker-reference': repository },
    image: { 'docker-manifest-digest': `sha256:${fixture.imageDigest}` } } };
  const payload = JSON.stringify(claims);
  const signatureBytes = sign('sha256', Buffer.from(payload), keys.privateKey);
  const signature = signatureBytes.toString('base64');
  const reads: string[] = [];
  function read(_repository: string, resource: string)
  {
    reads.push(resource);
    if (resource === signatureResource) {
      const signed = fault === faultExample.Unsigned ? {} : { payload, signature };
      return Promise.resolve(Buffer.from(JSON.stringify(signed)));
    }
    if (fault === faultExample.Registry) {
      throw new Error('private registry credential');
    }
    const encoded = fixture.blobs[resource.slice(7)]!;
    const bytes = Buffer.from(encoded, 'base64');
    const blobNames = Object.keys(fixture.blobs);
    const configurationChanged = fault === faultExample.Config && resource.slice(7) === blobNames[1];
    const layerChanged = fault === faultExample.Layer && resource.slice(7) === blobNames[2];
    if (fault === faultExample.Tampered || configurationChanged || layerChanged) {
      bytes[0] = 0;
    }
    return Promise.resolve(bytes);
  }
  let syft = resolve('.tools/syft');
  if (fault === faultExample.Scanner) {
    syft = '/missing/syft';
  }
  if (fault === faultExample.Replaced) {
    syft = join(directory, 'syft');
    await copyFile(resolve('.tools/syft'), syft);
    scannerReplacement.path = syft;
    scannerReplacement.replaced = false;
  }
  if (fault === faultExample.Forged) {
    syft = join(directory, 'forged-syft');
    await writeFile(syft, `#!/bin/sh\ntouch "${syft}.called"\nexit 1\n`, { mode: 0o700 });
  }
  if (verificationFailures.includes(fault)) {
    syft = join(directory, 'must-not-scan');
    await writeFile(syft, '#!/bin/sh\ntouch "$0.called"\nexit 1\n', { mode: 0o700 });
  }
  const options = { run: execute, cosign: resolve('.tools/cosign'), syft,
    osiPath: resolve('.tools/osi.json'), reviewPath };
  try {
    const result = await inspectHostedLicences(request, trust, read, options, onSbom);
    assert.doesNotMatch(JSON.stringify(result), /private-fixture|registry.example|MIT|BEGIN PUBLIC/u);
    // Each resource is fetched once; inspection cannot replace verified bytes from the registry.
    const distinct = new Set(reads);
    assert.equal(distinct.size, reads.length);
    if (verificationFailures.includes(fault)) {
      assert.equal(existsSync(`${syft}.called`), false);
    }
    if (fault === faultExample.Replaced) {
      assert.equal(scannerReplacement.replaced, true);
      assert.equal(existsSync(`${syft}.called`), false);
    }
    if (fault === faultExample.Forged) {
      assert.equal(existsSync(`${syft}.called`), false);
    }
    return result;
  } finally {
    scannerReplacement.path = '';
    await rm(directory, { recursive: true, force: true });
  }
}

async function scanSignedInventory()
{
  const directory = await mkdtemp(join(tmpdir(), 'hosted-vulnerability-signed-'));
  const database = Buffer.from('reviewed database fixture');
  const databasePath = join(directory, 'database.tar.gz');
  await writeFile(databasePath, database);
  const hash = createHash('sha256');
  hash.update(database);
  const databaseDigest = hash.digest('hex');
  const settings = { binaryPath: resolve('.tools/grype'), databasePath, databaseDigest };
  const built = '2026-11-07T10:00:00Z';
  function run(_binary: string, args: string[])
  {
    if (args[1] === importDatabase) {
      return Promise.resolve({ stdout: '' });
    }
    if (args[1] === checkDatabase) {
      const status = { valid: true, schemaVersion: '6.0.0', built };
      return Promise.resolve({ stdout: JSON.stringify(status) });
    }
    const sbomPath = args[0]!.slice(5);
    const sbomBytes = readFileSync(sbomPath);
    const metadata = z.record(z.string(), z.json());
    const inventory = z.object({ source: z.object({ metadata }) });
    const sbomDocument = inventory.parse(JSON.parse(sbomBytes.toString()));
    const report = { matches: [],
      source: { type: scannerSource, target: sbomDocument.source.metadata },
      descriptor: { name: 'grype', version: '0.121.0',
        db: { built, schemaVersion: '6.0.0' } } };
    return Promise.resolve({ stdout: JSON.stringify(report) });
  }
  function checkSbom(sbom: Buffer, evidence: InventoryEvidence)
  {
    const platform = evidence.platform;
    if (platform !== amd64 && platform !== arm64) {
      throw new Error('Wrong platform');
    }
    const input: Parameters<typeof scanPinnedHostedSbom>[0] = {
      sbom, sbomDigest: evidence.sbomDigest,
      imageDigest: evidence.imageDigest, platform,
      packageCount: evidence.packageCount };
    function scanTime()
    {
      return Date.parse('2026-11-07T12:00:00Z');
    }
    return scanPinnedHostedSbom(input, settings, run, scanTime);
  }
  try {
    const result = await inspect('allowed', '', checkSbom);
    assert.equal(result.verdict, 'pass');
    if (result.verdict !== accepted) {
      throw new Error('Expected scanner evidence');
    }
    const digests = z.object({ imageDigest: z.string(), databaseDigest: z.string() });
    const evidence = digests.parse(result.evidence);
    assert.match(evidence.imageDigest, /^[a-f0-9]{64}$/u);
    assert.equal(evidence.databaseDigest, databaseDigest);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
it('scans the SBOM from the signed and licence-clean image', scanSignedInventory);

async function refuseOmittedPackage()
{
  const licenceOnly = await inspect('supplementary');
  assert.equal(licenceOnly.verdict, 'pass');
  let scans = 0;
  function checkSbom()
  {
    scans += 1;
    return Promise.resolve({ verdict: 'pass' });
  }
  const combined = await inspect('supplementary', '', checkSbom);
  assert.deepEqual(combined, { verdict: 'fail', reasonCode: 'licence_refused' });
  assert.equal(scans, 0);
}
it('refuses a reviewed package that Syft omitted before calling the vulnerability scanner',
  refuseOmittedPackage);

async function acceptsReviewedImage(mode: string)
{
  const result = await inspect(mode);
  assert.equal(result.verdict, 'pass');
  if (result.verdict !== accepted || !('sbomDigest' in result.evidence)) {
    throw new Error('Expected licence evidence');
  }
  assert.match(result.evidence.sbomDigest, /^[a-f0-9]{64}$/u);
  assert.match(result.evidence.reviewDigest, /^[a-f0-9]{64}$/u);
}
it.each(['allowed', 'debian', 'deleted'])(
  'accepts complete %s notices with real Syft', acceptsReviewedImage);
async function checkReplacedScanner()
{
  const result = await inspect('allowed', 'replaced-scanner');
  assert.equal(result.verdict, 'pass');
}
it('runs the verified Syft bytes when its original path changes', checkReplacedScanner);

async function checkForgedScanner()
{
  const result = await inspect('allowed', 'forged-scanner');
  assert.deepEqual(result, { verdict: 'unavailable', reasonCode: 'scanner_unavailable' });
}
it('refuses a forged Syft file that is present before it is read', checkForgedScanner);

async function rejectsLicence(mode: string)
{
  assert.deepEqual(await inspect(mode), { verdict: 'fail', reasonCode: 'licence_refused' });
}
it.each(['missing', 'unknown', 'changed', 'bundled', 'debian-layer', 'debian-contrib',
  'incomplete', 'unreviewed-file', 'missing-notice', 'application-cc0',
  'deleted-bundled', 'no-review'])(
  'refuses %s licence evidence', rejectsLicence);
async function rejectsBeforeScanning(fault: string)
{
  const result = await inspect('allowed', fault);
  const imageFailures = ['tampered', 'config', 'layer', 'architecture'];
  const reasonCode = imageFailures.includes(fault) ? imageRefused : signatureRefused;
  assert.deepEqual(result, { verdict: 'fail', reasonCode });
}
it.each(verificationFailures)(
  'refuses %s before Syft', rejectsBeforeScanning);
async function unavailable(fault: string)
{
  const result = await inspect('allowed', fault);
  assert.deepEqual(result, { verdict: 'unavailable', reasonCode: `${fault}_unavailable` });
}
it.each(['scanner', 'registry'])('reports %s outage without private details', unavailable);
