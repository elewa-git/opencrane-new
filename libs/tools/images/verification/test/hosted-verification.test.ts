/** @file Check real offline signatures and altered publisher, image and tool inputs. */
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, it, vi } from 'vitest';
import { z } from 'zod';
import { hostedImageCheckedSchema } from '@opencrane/events-tools-images';
import { verifyHostedImage, currentHostedVerification } from '../src/hosted-verification.ts';
import { verifyPublisherSignature } from '../src/hosted-cosign.ts';

import { manifestSchema } from '../src/schemas.ts';

const keyFormat = 'spki';
const defaultArchitecture = 'amd64';
const layerLayout = 'layers';
const manifestFormat = 'application/vnd.oci.image.manifest.v1+json';
const indexFormat = 'application/vnd.oci.image.index.v1+json';
const signatureClaim = 'cosign container image signature';
const accepted = 'pass';
const signatureRefused = 'signature_refused';
const imageRefused = 'image_refused';

const repository = 'registry.example/publisher/tool';
const cosign = `${process.cwd()}/.tools/cosign`;
const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const publicKey = publicPem(keys.publicKey);
const otherKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const execute = promisify(execFile);
const cosignReplacement = vi.hoisted(function trackCosignCopy()
{
  return { source: '', replaced: false };
});
vi.mock('node:fs/promises', async function mockCosignRead(importOriginal)
{
  const original = await importOriginal<typeof import('node:fs/promises')>();
  async function readFileWithReplacement(...args: Parameters<typeof original.readFile>)
  {
    const bytes = await original.readFile(...args);
    const path = args[0];
    if (typeof path === 'string' && path.endsWith('/cosign') &&
      path.includes('hosted-signature-') && cosignReplacement.source.length > 0 &&
      !cosignReplacement.replaced) {
      cosignReplacement.replaced = true;
      const replacement = `#!/bin/sh\ntouch "${cosignReplacement.source}.called"\nprintf 'Verified OK\\n'\n`;
      await original.writeFile(cosignReplacement.source, replacement, { mode: 0o700 });
    }
    return bytes;
  }
  return { ...original, readFile: readFileWithReplacement };
});

function publicPem(key: KeyObject)
{
  const exported = key.export({ type: keyFormat, format: 'pem' });
  return exported.toString();
}
function fetchCosign()
{
  execFileSync('sh', ['scripts/fetch-cosign.sh'], { stdio: 'pipe', timeout: 120_000 });
}
beforeAll(fetchCosign, 120_000);
function hash(bytes: Uint8Array)
{
  const digest = createHash('sha256');
  digest.update(bytes);
  return digest.digest('hex');
}
function bytes(value: z.core.util.JSONType)
{
  return Buffer.from(JSON.stringify(value));
}
function descriptor(value: Buffer, mediaType: string)
{
  return { digest: `sha256:${hash(value)}`, size: value.length, mediaType };
}
function fixture(architecture = defaultArchitecture)
{
  const blobs = new Map<string, Buffer>();
  const reads: string[] = [];
  const layer = Buffer.alloc(1024);
  const lastLayer = Buffer.alloc(2048);
  const config = bytes({ os: 'linux', architecture,
    rootfs: { type: layerLayout, diff_ids: [`sha256:${hash(layer)}`, `sha256:${hash(lastLayer)}`] },
    config: { Cmd: ['/candidate-must-never-run'] } });
  const manifestFields = {
    schemaVersion: 2,
    mediaType: manifestFormat,
    config: descriptor(config, 'application/vnd.oci.image.config.v1+json'),
    layers: [descriptor(layer, 'application/vnd.oci.image.layer.v1.tar'),
      descriptor(lastLayer, 'application/vnd.oci.image.layer.v1.tar')],
  };
  const manifest = bytes(manifestFields);
  const imageDigest = hash(manifest);
  const request = { repository, imageDigest, platform: `linux/${architecture}` };
  const trust = { version: 1, repository, publicKey, revoked: false };
  function signed(subject = imageDigest, identity = repository, signingKey = keys.privateKey)
  {
    const payload = JSON.stringify({ critical: {
      identity: { 'docker-reference': identity },
      image: { 'docker-manifest-digest': `sha256:${subject}` },
      type: signatureClaim } });
    const signedBytes = sign('sha256', Buffer.from(payload), signingKey);
    const signature = signedBytes.toString('base64');
    blobs.set('signature', bytes({ payload, signature }));
  }
  signed();
  blobs.set(`sha256:${imageDigest}`, manifest);
  blobs.set(`sha256:${hash(config)}`, config);
  blobs.set(`sha256:${hash(layer)}`, layer);
  blobs.set(`sha256:${hash(lastLayer)}`, lastLayer);
  function read(scope: string, resource: string)
  {
    assert.equal(scope, repository);
    reads.push(resource);
    const value = blobs.get(resource);
    if (!value) {
      throw new Error('private registry credential must not escape');
    }
    return Promise.resolve(value);
  }
  function verify(binary = cosign)
  {
    return verifyHostedImage(request, trust, read, binary, execute);
  }
  return {
    blobs, reads, request, trust, signed, verify, manifestFields, manifest, config, layer, lastLayer,
  };
}

async function acceptsExactImage(architecture: string)
{
  const image = fixture(architecture);
  const result = await image.verify();
  assert.partialDeepStrictEqual(result, { verdict: 'pass', evidence: {
    imageDigest: image.request.imageDigest, platform: image.request.platform, trustVersion: 1,
  } });
  if (result.verdict !== accepted)
  {
    throw new Error('Expected verified image');
  }
  assert.equal(currentHostedVerification(result.evidence, image.request, image.trust), true);
  const receipt = JSON.stringify(result);
  assert.equal(receipt.includes(repository), false);
  assert.equal(receipt.includes(publicKey), false);
  assert.equal(image.reads.length, 5);
  // Keep incomplete checks outside the result writer; Continue still needs all four passes.
  const dated = { verdict: 'pass', checkedAt: '2026-10-16T00:00:00Z',
    expiresAt: '2026-10-16T01:00:00Z', engineVersion: 'fixture',
    reportDigest: image.request.imageDigest };
  const incomplete = { serverId: 'fixture', attemptId: 1,
    imageDigest: image.request.imageDigest, platform: image.request.platform,
    checks: { signature: dated, licence: dated,
      vulnerability: { verdict: 'not_run' }, malware: { verdict: 'not_run' } } };
  const saved = hostedImageCheckedSchema.safeParse(incomplete);
  assert.equal(saved.success, false);
}
it.each(['amd64', 'arm64'])('verifies the signed %s subject and all stored bytes', acceptsExactImage);

const signedFile = z.object({ payload: z.string(), signature: z.string() });

function savedSignature(image: ReturnType<typeof fixture>)
{
  const saved = image.blobs.get('signature');
  if (!saved)
    throw new Error('Expected the detached signature in the fixture');
  const text = saved.toString();
  return signedFile.parse(JSON.parse(text));
}

async function verifiesWithoutNetwork()
{
  const directory = await mkdtemp(join(tmpdir(), 'hosted-offline-test-'));
  try {
    const tracePath = join(directory, 'network.trace');
    const keyPath = join(directory, 'publisher.pem');
    const payloadPath = join(directory, 'payload');
    const signaturePath = join(directory, 'signature');
    const image = fixture();
    const signed = savedSignature(image);
    await writeFile(keyPath, publicKey);
    await writeFile(payloadPath, signed.payload);
    await writeFile(signaturePath, signed.signature);
    // Block socket creation and record attempts across every Cosign thread.
    const traceArguments = ['5s', 'strace', '-f', '-e', 'trace=network',
      '-e', 'inject=socket:error=EACCES', '-o', tracePath, cosign,
      'verify-blob', '--key', keyPath, '--signature', signaturePath,
      '--offline', '--insecure-ignore-tlog', payloadPath];
    await execute('timeout', traceArguments, { timeout: 10_000, maxBuffer: 64 * 1024,
      env: { HOME: directory, PATH: '/usr/bin:/bin', SIGSTORE_REKOR_PUBLIC_KEY: keyPath } });
    const result = await image.verify();
    const networkTrace = await readFile(tracePath, 'utf8');
    assert.doesNotMatch(networkTrace, /socket\(AF_INET6?,/u);
    assert.equal(networkTrace.includes('exited with 0'), true);
    assert.equal(result.verdict, 'pass');
    assert.equal(image.reads.length, 5);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
it('verifies a valid signature with no outbound network attempts', verifiesWithoutNetwork);

async function forgedSuccessCannotVerifySignature()
{
  const directory = await mkdtemp(join(tmpdir(), 'hosted-forged-cosign-'));
  try {
    const binary = join(directory, 'cosign');
    await writeFile(binary, '#!/bin/sh\nprintf "Verified OK\\n"\n', { mode: 0o700 });
    const image = fixture();
    assert.deepEqual(await image.verify(binary), { verdict: 'unavailable',
      reasonCode: 'verifier_unavailable' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
it('does not trust a forged Cosign success string', forgedSuccessCannotVerifySignature);

async function runsCheckedCosignAfterOriginalPathChanges()
{
  const directory = await mkdtemp(join(tmpdir(), 'hosted-cosign-replaced-'));
  const source = join(directory, 'cosign');
  try {
    await copyFile(cosign, source);
    cosignReplacement.source = source;
    cosignReplacement.replaced = false;
    const image = fixture();
    const result = await image.verify(source);
    assert.equal(cosignReplacement.replaced, true);
    assert.equal(result.verdict, 'pass');
    assert.equal(existsSync(`${source}.called`), false);
  } finally {
    cosignReplacement.source = '';
    await rm(directory, { recursive: true, force: true });
  }
}
it('runs the checked Cosign copy after the supplied path changes', runsCheckedCosignAfterOriginalPathChanges);

const SignatureFault = {
  Unsigned: 'unsigned',
  Key: 'wrong_key',
  Subject: 'wrong_subject',
  Repository: 'wrong_repository',
  Revoked: 'revoked',
  OtherRepository: 'scope',
  Malformed: 'malformed',
  InstallerKey: 'installer_key',
} as const;
const signatureFailures = Object.values(SignatureFault);

async function refusesSignature(mode: typeof signatureFailures[number])
{
  const image = fixture();
  if (mode === SignatureFault.Unsigned) {
    image.blobs.set('signature', bytes({}));
  }
  if (mode === SignatureFault.Key) {
    image.signed(undefined, undefined, otherKeys.privateKey);
  }
  if (mode === SignatureFault.Subject) {
    image.signed('a'.repeat(64));
  }
  if (mode === SignatureFault.Repository) {
    image.signed(undefined, 'registry.example/other');
  }
  if (mode === SignatureFault.Revoked) {
    image.trust.revoked = true;
  }
  if (mode === SignatureFault.OtherRepository) {
    image.trust.repository += '-other';
  }
  if (mode === SignatureFault.Malformed) {
    image.blobs.set('signature', Buffer.from('private package text'));
  }
  if (mode === SignatureFault.InstallerKey) {
    image.signed(undefined, undefined, otherKeys.privateKey);
    const installerTrust = { publicKey: publicPem(otherKeys.publicKey) };
    Object.assign(image.request, installerTrust);
  }
  assert.deepEqual(await image.verify(), { verdict: 'fail', reasonCode: 'signature_refused' });
  assert.equal(image.reads.includes(`sha256:${image.request.imageDigest}`), false);
}
it.each(signatureFailures)('refuses %s before reading candidate bytes', refusesSignature);

const signedParts = ['manifest', 'config', 'layer', 'lastLayer'] as const;
async function refusesTamperedBytes(part: typeof signedParts[number])
{
  const image = fixture();
  const digest = `sha256:${hash(image[part])}`;
  image.blobs.set(digest, Buffer.from('tampered private bytes'));
  assert.deepEqual(await image.verify(), { verdict: 'fail', reasonCode: 'image_refused' });
}
it.each(signedParts)('refuses tampered %s', refusesTamperedBytes);

const ManifestFault = { Index: 'index', Size: 'size', Layer: 'layer_type' } as const;
const substitutions = Object.values(ManifestFault);

async function refusesManifest(mode: typeof substitutions[number])
{
  const image = fixture();
  const original = { ...image.manifestFields };
  if (mode === ManifestFault.Index) {
    original.mediaType = indexFormat;
  }
  if (mode === ManifestFault.Size)
  {
    const config = descriptor(image.config, 'application/vnd.oci.image.config.v1+json');
    original.config = { ...config, size: 1 };
  }
  if (mode === ManifestFault.Layer) {
    original.layers = [descriptor(image.layer, 'foreign/layer')];
  }
  const changed = bytes(original);
  image.request.imageDigest = hash(changed);
  image.blobs.set(`sha256:${hash(changed)}`, changed);
  image.signed(hash(changed));
  assert.deepEqual(await image.verify(), { verdict: 'fail', reasonCode: 'image_refused' });
}
it.each(substitutions)('refuses signed %s substitution', refusesManifest);

async function refusesArchitecture()
{
  const image = fixture('arm64');
  image.request.platform = 'linux/amd64';
  assert.deepEqual(await image.verify(), { verdict: 'fail', reasonCode: 'image_refused' });
  assert.equal(image.reads.includes(`sha256:${hash(image.layer)}`), false);
}
it('refuses the wrong architecture before reading layers', refusesArchitecture);

async function invalidatesTrust()
{
  const image = fixture();
  const result = await image.verify();
  if (result.verdict !== accepted)
  {
    throw new Error('Expected verified image');
  }
  const changes = [{ version: 2 }, { revoked: true }, { repository: `${repository}-other` },
    { publicKey: publicPem(otherKeys.publicKey) }];
  for (const change of changes) {
    const trust = { ...image.trust, ...change };
    assert.equal(currentHostedVerification(result.evidence, image.request, trust), false);
  }
  const request = { ...image.request, platform: 'linux/arm64' };
  assert.equal(currentHostedVerification(result.evidence, request, image.trust), false);
}
it('invalidates old evidence after rotation, revocation, scope or platform changes', invalidatesTrust);

async function unavailableRegistry()
{
  const image = fixture();
  image.blobs.delete(`sha256:${hash(image.layer)}`);
  assert.deepEqual(await image.verify(), { verdict: 'unavailable', reasonCode: 'registry_unavailable' });
}
it('reports a registry outage without exposing private error data', unavailableRegistry);
async function unavailableVerifier()
{
  const image = fixture();
  assert.deepEqual(await image.verify('/missing/cosign'), { verdict: 'unavailable',
    reasonCode: 'verifier_unavailable' });
  assert.equal(image.reads.includes(`sha256:${image.request.imageDigest}`), false);
}
it('reports a missing verifier before reading candidate bytes', unavailableVerifier);

async function unreadablePublisherKeyIsUnavailable()
{
  const image = fixture();
  const signed = savedSignature(image);
  const verdict = await verifyPublisherSignature(cosign, 'not a public key',
    signed.payload, signed.signature, execute);
  assert.equal(verdict, 'unavailable');
}
it('keeps a real Cosign key-file error separate from signature failure',
  unreadablePublisherKeyIsUnavailable);

async function refusesChangedTrustDuringRead()
{
  const image = fixture();
  function read(_scope: string, resource: string)
  {
    if (resource === `sha256:${hash(image.layer)}`) {
      image.trust.revoked = true;
    }
    return Promise.resolve(image.blobs.get(resource)!);
  }
  const result = await verifyHostedImage(image.request, image.trust, read, cosign, execute);
  const expected = { verdict: 'fail', reasonCode: 'signature_refused' };
  assert.deepEqual(result, expected);
}
it('refuses trust revoked while reading the image', refusesChangedTrustDuringRead);

async function unavailableStalledRegistry()
{
  const image = fixture();
  function neverCompletes()
  {
    return new Promise<Uint8Array>(keepPending);
  }
  function keepPending()
  {
    // Model a registry that ignores cancellation.
  }
  const result = await verifyHostedImage(image.request, image.trust, neverCompletes, cosign, execute);
  const expected = { verdict: 'unavailable', reasonCode: 'registry_unavailable' };
  assert.deepEqual(result, expected);
}
it('bounds a stalled registry read', unavailableStalledRegistry);

type LargeManifest = ReturnType<typeof fixture>['manifestFields'] & { annotations?: string };
const Oversize = {
  Signature: 'signature', Manifest: 'manifest', Config: 'config',
  Count: 'count', Layer: 'layer', Total: 'total',
} as const;
const excessive = Object.values(Oversize);

async function refusesBounds(mode: typeof excessive[number])
{
  const image = fixture();
  if (mode === Oversize.Signature) {
    image.blobs.set('signature', Buffer.alloc(65_537));
  } else {
    const original: LargeManifest = { ...image.manifestFields };
    if (mode === Oversize.Manifest) {
      original.annotations = 'x'.repeat(1024 * 1024);
    }
    if (mode === Oversize.Config) {
      const config = bytes({ architecture: 'amd64', os: 'linux', extra: 'x'.repeat(1024 * 1024) });
      original.config = descriptor(config, 'application/vnd.oci.image.config.v1+json');
      image.blobs.set(`sha256:${hash(config)}`, config);
    }
    const layer = descriptor(image.layer, 'application/vnd.oci.image.layer.v1.tar');
    if (mode === Oversize.Total) {
      const largeLayer = Buffer.alloc(32 * 1024 * 1024);
      const largeDescriptor = descriptor(largeLayer, 'application/vnd.oci.image.layer.v1.tar');
      image.blobs.set(largeDescriptor.digest, largeLayer);
      const layers = Array<typeof largeDescriptor>(4);
      original.layers = layers.fill(largeDescriptor);
    }
    if (mode === Oversize.Count) {
      const layers = Array<typeof layer>(65);
      original.layers = layers.fill(layer);
    }
    if (mode === Oversize.Layer) {
      original.layers = [{ ...layer, size: 32 * 1024 * 1024 + 1 }];
    }
    const changed = bytes(original);
    image.request.imageDigest = hash(changed);
    image.blobs.set(`sha256:${hash(changed)}`, changed);
    image.signed(hash(changed));
  }
  const reasonCode = mode === Oversize.Signature ? signatureRefused : imageRefused;
  assert.deepEqual(await image.verify(), { verdict: 'fail', reasonCode });
}
it.each(excessive)('refuses excess %s bytes or count', refusesBounds);

function recogniseZstdLayer()
{
  const image = fixture();
  const manifest = image.manifestFields;
  const zstd = 'application/vnd.oci.image.layer.v1.tar+zstd';
  const layer = { ...manifest.layers[0]!, mediaType: zstd };
  const reply = manifestSchema.safeParse({ ...manifest, layers: [layer] });
  assert.equal(reply.success, true);
}
it('recognises a Zstandard layer in a publisher manifest', recogniseZstdLayer);
