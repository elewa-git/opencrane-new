/** @file Check the real signing and inventory tools against an inert local test image. */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { states as jobStates } from 'pg-boss';
import { it } from 'vitest';
import { z } from 'zod';

import { tokenIssuer } from '@opencrane/auth/tokens';
import { databases, until } from '@opencrane/authz/testing';
import { event as fixtureEvent, natsFixture } from '@opencrane/event-store/testing';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { HandlerRuntime } from '@opencrane/handlers/queue';
import { readHostedAdmission } from '@opencrane/tools-hosted-admission/reader';
import { inspectHostedLicences } from '@opencrane/tools-images-licences';
import { verifyHostedImage } from '@opencrane/tools-images-verification';
import { createLogger } from '@opencrane/observability';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';
import { hostedImageCheckHandler, recoverHostedImageChecks }
  from '@opencrane/tools-catalogue/hosted-image-check';
import type { Scan, ScanResult } from '@opencrane/tools-images-contracts/scan';
import type { Attempt } from '@opencrane/tools-images-contracts/settings/types';

import { createScannerService } from '../../../../infra/clamav/service.mjs';
import { runAndWriteHostedImageCheck } from '../../../../infra/clamav/image-worker.mjs';
import { sharedCertificates } from '../../../../libs/event-store/main/test/certificates.ts';
import { trustedHostedImageInputs } from '../../src/dispatcher/hosted-image-inputs.ts';

const execute = promisify(execFile);
const silo = 'test';
const serverId = 'local-tools-image';
const repository = 'registry.example/team/image';
const tools = { cosign: resolve('.tools/cosign'), syft: resolve('.tools/syft'),
  osiPath: resolve('.tools/osi.json'), binaryPath: resolve('.tools/grype') };
const toolPaths = Object.values(tools);
const installed = toolPaths.every(existsSync);

type ScanPart = { sha256: string; byteCount: number };
type JobState = { state: string };

// Match the records written by Cosign and the image reader independently.
const signatureClaim = 'cosign container image signature';
const signatureResource = 'signature';
const publicKeyEncoding = 'spki';
const rejectedImage = 'rejected';
const unavailableInputs = { message: 'Trusted image inputs unavailable' };
const signatureRefused = { verdict: 'fail', reasonCode: 'signature_refused' };
const skipped = { verdict: 'not_run' };

const imageFixtureSchema = z.object({ imageDigest: z.string(),
  blobs: z.record(z.string(), z.string()), review: z.record(z.string(), z.json()) });
const manifestSchema = z.object({ config: z.object({ digest: z.string() }),
  layers: z.array(z.object({ digest: z.string() })) });

async function localImage(directory: string, badSignature: boolean)
{
  const output = execFileSync('python3',
    ['libs/tools/images/licences/test/hosted-licence-fixture.py', 'allowed'],
    { timeout: 10_000, maxBuffer: 2 * 1024 * 1024 });
  const image = imageFixtureSchema.parse(JSON.parse(output.toString()));
  const bundleDirectory = join(directory, silo, image.imageDigest);
  const blobDirectory = join(bundleDirectory, 'blobs');
  await mkdir(blobDirectory, { recursive: true });
  for (const [name, encoded] of Object.entries(image.blobs)) {
    await writeFile(join(blobDirectory, name), Buffer.from(encoded, 'base64'));
  }
  const manifest = Buffer.from(image.blobs[image.imageDigest]!, 'base64');
  const descriptor = manifestSchema.parse(JSON.parse(manifest.toString()));
  const config = Buffer.from(image.blobs[descriptor.config.digest.slice(7)]!, 'base64');
  await writeFile(join(bundleDirectory, 'manifest.json'), manifest);
  await writeFile(join(bundleDirectory, 'config.json'), config);
  await writeFile(join(directory, 'review.json'), JSON.stringify(image.review));

  const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const otherKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const payload = JSON.stringify({ critical: {
    type: signatureClaim,
    identity: { 'docker-reference': repository },
    image: { 'docker-manifest-digest': `sha256:${image.imageDigest}` },
  } });
  const signingKey = badSignature ? otherKeys.privateKey : keys.privateKey;
  const signed = sign('sha256', Buffer.from(payload), signingKey);
  const signature = signed.toString('base64');
  await writeFile(join(bundleDirectory, 'signature.json'), JSON.stringify({ payload, signature }));
  const exported = keys.publicKey.export({ type: publicKeyEncoding, format: 'pem' });
  const publicKey = exported.toString();
  return { image, publicKey, bundleDirectory };
}

function scanFacts(input: ScanPart, updated: string)
{
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10_000).toISOString();
  const database = { file: 'main.cvd', sha256: 'a'.repeat(64),
    version: 42, builtAt: updated };
  function databaseFor(file: string)
  {
    return { ...database, file };
  }
  const databases = ['main.cvd', 'daily.cld', 'bytecode.cvd'].map(databaseFor);
  return { ...input, verdict: 'clean', imageDigest: `sha256:${'a'.repeat(64)}`,
    manifestDigest: `sha256:${'b'.repeat(64)}`, databases,
    databaseUpdatedAt: updated, checkedAt, expiresAt };
}

async function closeScannerService(service: ReturnType<typeof createScannerService>)
{
  service.closeAllConnections();
  function waitForClose(resolveClose: () => void)
  {
    function finished()
    {
      resolveClose();
    }
    service.close(finished);
  }
  await new Promise<void>(waitForClose);
}

async function exerciseLocalTools(badSignature: boolean, staleDatabase = false,
  brokenBinary = false)
{
  const directory = await mkdtemp(join(tmpdir(), 'hosted-local-tools-'));
  const fixture = await natsFixture();
  const storage = await databases();
  function failed()
  {
    throw new Error('Fixture database unavailable');
  }
  const db = connectProjectionDb(storage.queue.options.connectionString!, failed);
  const logger = createLogger('local-image-tools-test', { level: 'silent' });
  const previousCustody = process.env['HOSTED_IMAGE_CUSTODY_FILE'];
  let runtime: HandlerRuntime | undefined;
  let service: ReturnType<typeof createScannerService> | undefined;
  try {
    const { image, publicKey, bundleDirectory } = await localImage(directory, badSignature);
    await sharedCertificates(directory);
    const scannerSettings = { url: '', caFile: join(directory, 'ca.crt'),
      privateKeyPath: join(directory, 'server.key'), issuer: 'https://issuer.invalid',
      imageDigest: `sha256:${'a'.repeat(64)}`,
      manifestDigest: `sha256:${'b'.repeat(64)}` };
    const issuer = await tokenIssuer({ ...scannerSettings,
      scannerIdentity: { service: 'image-worker' as const, silo } });
    const trust = [{ issuer: scannerSettings.issuer, jwks: issuer.jwks,
      services: { 'image-worker': silo } }];
    const tls = { key: await readFile(join(directory, 'server.key')),
      cert: await readFile(join(directory, 'server.crt')) };
    let scanCalls = 0;
    let updatedAt = Date.now() - 1_000;
    if (staleDatabase)
      updatedAt -= 86_400_000;
    const updated = new Date(updatedAt).toISOString();
    function scan(input: ScanPart)
    {
      scanCalls += 1;
      const factsInput = { sha256: input.sha256, byteCount: input.byteCount };
      return Promise.resolve(scanFacts(factsInput, updated));
    }
    const scanner = { scan, signal: new AbortController().signal,
      databaseUpdatedAt: updated };
    service = createScannerService({ scanner, tls, trust });
    service.listen(0, '127.0.0.1');
    await once(service, 'listening');
    const address = service.address();
    if (!address || typeof address === 'string')
      throw new Error('Scanner unavailable');
    scannerSettings.url = `https://127.0.0.1:${address.port}/scan/image-part`;

    let cosignPath = tools.cosign;
    if (brokenBinary) {
      cosignPath = join(directory, 'forged-cosign');
      await writeFile(cosignPath, '#!/bin/sh\nprintf "Verified OK\\n"\n', { mode: 0o700 });
    }

    const custody = { silo, bundleDirectory: directory,
      trust: { version: 1, repository, publicKey, revoked: false },
      scanner: scannerSettings,
      tools: { ...tools, cosign: cosignPath, reviewPath: join(directory, 'review.json'),
        databasePath: join(directory, 'missing-database.tar.gz'),
        databaseDigest: 'c'.repeat(64) } };
    const custodyPath = join(directory, 'custody.json');
    await writeFile(custodyPath, JSON.stringify(custody));
    process.env['HOSTED_IMAGE_CUSTODY_FILE'] = custodyPath;

    const request = { repository, imageDigest: image.imageDigest, platform: 'linux/amd64' };
    async function read(_repository: string, resource: string)
    {
      assert.equal(_repository, repository);
      if (resource === signatureResource) {
        return readFile(join(bundleDirectory, 'signature.json'));
      }
      if (resource === `sha256:${image.imageDigest}`) {
        return readFile(join(bundleDirectory, 'manifest.json'));
      }
      return readFile(join(bundleDirectory, 'blobs', resource.slice(7)));
    }
    const signature = await verifyHostedImage(request, custody.trust, read, cosignPath, execute);
    if (badSignature) {
      assert.deepEqual(signature, signatureRefused);
    } else if (brokenBinary) {
      assert.deepEqual(signature, { verdict: 'unavailable', reasonCode: 'verifier_unavailable' });
    } else {
      assert.equal(signature.verdict, 'pass');
      const licenceTools = { ...custody.tools, run: execute };
      const licence = await inspectHostedLicences(request, custody.trust, read, licenceTools);
      assert.equal(licence.verdict, 'pass');
    }

    const data = { serverId, registeredBy: 'alice', kind: ToolServerSource.Hosted,
      locator: `${repository}@sha256:${image.imageDigest}`,
      installation: { attemptId: 1, platform: 'linux/amd64',
        upstream: { host: 'api.github.com', port: 443 } } };
    const base = fixtureEvent('registration', `mcp-${serverId}`, 'mcp.server_registered');
    const registration = { ...base, data,
      principal: { kind: PrincipalKind.Human, id: 'alice' } };
    const saved = await fixture.store.append({ event: registration, expectedSequence: 0 });
    assert.equal(saved.status, 'appended');
    const canceled = new AbortController();
    canceled.abort();
    const canceledInputs = await trustedHostedImageInputs(fixture.store, silo, registration);
    const currentAttempt: Attempt = { silo, serverId, attemptId: 1,
      imageDigest: image.imageDigest, platform: 'linux/amd64' };
    const wrongAttempts: Attempt[] = [
      { ...currentAttempt, silo: 'other' },
      { ...currentAttempt, attemptId: 2 },
      { ...currentAttempt, imageDigest: 'd'.repeat(64) },
      { ...currentAttempt, platform: 'linux/arm64' },
    ];
    const wrongPreparationAttempt = { ...currentAttempt, attemptId: 999 };
    await assert.rejects(canceledInputs.prepareImage(wrongPreparationAttempt), unavailableInputs);
    for (const wrongAttempt of wrongAttempts) {
      await assert.rejects(canceledInputs.readIndependentChecks(wrongAttempt), unavailableInputs);
    }
    const wrongRepository = { ...request, repository: 'registry.example/other' };
    const wrongSource = await verifyHostedImage(
      wrongRepository, custody.trust, read, tools.cosign, execute,
    );
    assert.deepEqual(wrongSource, signatureRefused);
    const savedManifest = await readFile(join(bundleDirectory, 'manifest.json'), 'utf8');
    const manifest = manifestSchema.parse(JSON.parse(savedManifest));
    const layerPath = join(bundleDirectory, 'blobs', manifest.layers[0]!.digest.slice(7));
    const layerBytes = await readFile(layerPath);
    await rm(layerPath);
    await assert.rejects(canceledInputs.prepareImage(currentAttempt), unavailableInputs);
    await writeFile(layerPath, layerBytes);
    const canceledResult = await runAndWriteHostedImageCheck(fixture.store, silo, serverId, 1,
      canceledInputs.prepareImage, canceledInputs.readSettings,
      canceledInputs.readIndependentChecks, canceled.signal);
    assert.deepEqual(canceledResult, { status: AppendStatus.Unavailable });
    assert.equal(scanCalls, 0);
    assert.equal((await readHostedAdmission(fixture.store, silo, serverId))?.checks, undefined);
    async function readInputs(event: EventEnvelope)
    {
      return trustedHostedImageInputs(fixture.store, silo, event);
    }
    const scanFinished = Promise.withResolvers<ScanResult>();

    /** Let the real tools finish before checking whether the queue recorded their outcome. */
    function observeScan(...inputs: Parameters<Scan>): Promise<ScanResult>
    {
      const result = runAndWriteHostedImageCheck(...inputs);
      scanFinished.resolve(result);
      return result;
    }

    const handler = hostedImageCheckHandler(fixture.store, silo, observeScan, readInputs);
    function unusedQuery()
    {
      return Promise.resolve({ rows: [] });
    }
    const transaction = { query: unusedQuery };
    const wrongActor = { ...registration,
      principal: { kind: PrincipalKind.Human, id: 'another-person' } };
    const wrongSilo = { ...registration, silo: 'other' };
    await handler.handle(wrongActor, transaction);
    await handler.handle(wrongSilo, transaction);
    assert.equal(scanCalls, 0);
    assert.equal((await readHostedAdmission(fixture.store, silo, serverId))?.checks, undefined);
    runtime = new HandlerRuntime({ db: db.db, logger, silo, handlers: [handler],
      retryLimit: 0 });
    await runtime.start();
    assert.equal(await recoverHostedImageChecks(runtime, fixture.reader, fixture.store), 1);
    await runtime.work(1);
    const result = await scanFinished.promise;
    const expected = badSignature ? AppendStatus.Appended : AppendStatus.Unavailable;
    assert.equal(result.status, expected);

    async function completed()
    {
      const admission = await readHostedAdmission(fixture.store, silo, serverId);
      if (badSignature)
        return admission?.status === rejectedImage;
      const jobs = await storage.queue.query<JobState>(
        "SELECT state FROM pgboss.job WHERE name='check-hosted-image'");
      function failedJob(job: JobState)
      {
        return job.state === jobStates.failed;
      }
      return jobs.rows.some(failedJob);
    }
    await until(completed);
    const admission = await readHostedAdmission(fixture.store, silo, serverId);
    if (staleDatabase) {
      assert.equal(scanCalls, 0);
    } else {
      assert.ok(scanCalls > 0);
    }
    if (badSignature) {
      assert.equal(admission?.status, 'rejected');
      assert.equal(admission?.checks?.signature.verdict, 'fail');
      const checkedAt = admission?.checks?.signature;
      if (!checkedAt || !('checkedAt' in checkedAt)) {
        throw new Error('Missing dated signature refusal');
      }
      assert.ok(Date.parse(checkedAt.checkedAt) <= Date.now());
      assert.deepEqual(admission?.checks?.licence, skipped);
      assert.deepEqual(admission?.checks?.vulnerability, skipped);
      const scansBeforeRestart = scanCalls;
      await runtime.stop();
      runtime = new HandlerRuntime({ db: db.db, logger, silo, handlers: [handler],
        retryLimit: 0 });
      await runtime.start();
      await recoverHostedImageChecks(runtime, fixture.reader, fixture.store);
      await runtime.work(1);
      assert.equal(scanCalls, scansBeforeRestart);
      const eventTypes: EventEnvelope['type'][] = [];
      for await (const row of fixture.store.readStream(`mcp-${serverId}`, 1,
        performance.now() + 10_000)) {
        eventTypes.push(row.event.type);
      }
      assert.deepEqual(eventTypes, [
        'mcp.server_registered', 'mcp.image_scan_claimed', 'mcp.image_checked',
      ]);
    } else {
      // The missing Grype database is an outage, so clean malware cannot admit this image.
      assert.equal(admission?.status, 'checking');
      assert.equal(admission?.checks, undefined);
    }
  } finally {
    if (runtime)
      await runtime.stop();
    if (service)
      await closeScannerService(service);
    await db.close();
    await storage.close();
    await fixture.close();
    await rm(directory, { recursive: true, force: true });
    if (previousCustody) {
      process.env['HOSTED_IMAGE_CUSTODY_FILE'] = previousCustody;
    } else {
      delete process.env['HOSTED_IMAGE_CUSTODY_FILE'];
    }
  }
}

function cleanStillWaits()
{
  return exerciseLocalTools(false);
}
function realSignatureRefusal()
{
  return exerciseLocalTools(true);
}
function staleScannerDate()
{
  return exerciseLocalTools(false, true);
}
function brokenVerifier()
{
  return exerciseLocalTools(false, false, true);
}

it.skipIf(!installed)('keeps a clean scan waiting after real Cosign and Syft checks',
  cleanStillWaits, 120_000);
it.skipIf(!installed)('saves one real Cosign refusal and does not rescan after restart',
  realSignatureRefusal, 120_000);
it.skipIf(!installed)('leaves a clean image waiting when scanner dates are stale',
  staleScannerDate, 120_000);
it.skipIf(!installed)('does not save a failure from a forged success program',
  brokenVerifier, 120_000);
