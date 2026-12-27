/** @file Bind every upload to a verified scan of the same bytes in the same silo. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';

import { z } from 'zod';

import { ScannerPurpose, ScannerService, tokenIssuer } from '@opencrane/auth/tokens';
import { sha256Hex as hash } from '@opencrane/events-digest';
import { maximumFileBytes } from '@opencrane/events-files';
import { FileScanResult } from '@opencrane/events-files/names';
import { FileDependency, FileUnavailable } from '@opencrane/files/refusals';

import type { ScannerSettings, ScanVerdict, UploadBinding } from './scan.types.ts';

const scanDeadlineMs = 60_000;
const maximumVerdictAgeMs = 120_000;
const maximumReplyBytes = 4_096;
const requiredDatabases = 3;
const scanProtocol = 'https:';
const uploadPath = '/scan/upload';
const replyFormat = 'application/json';
const text = z.string();
const integer = z.int();
const isoDate = z.iso.datetime();

const digest = text.regex(/^sha256:[a-f0-9]{64}$/u);
// Allow one serving scanner and its replacement during a rolling update.
const releases = z.array(digest);
const requiredRelease = releases.min(1);
const approvedDigests = requiredRelease.max(2);
const sha256 = text.regex(/^[a-f0-9]{64}$/u);
const database = z.strictObject({
  file: text.regex(/^(main|daily|bytecode)\.(cvd|cld)$/u),
  sha256, version: integer.positive(), builtAt: isoDate,
});
// Only this client decides when the approved list is out of date.
const scannerVerdicts = [FileScanResult.Clean, FileScanResult.Infected] as const;
const maximumListAgeMs = 24 * 60 * 60 * 1_000;
const databases = z.array(database);
const resultSchema = z.strictObject({
  purpose: z.literal(ScannerPurpose.Upload), silo: text, requestId: z.uuid(), fileId: text,
  sha256, byteCount: integer.nonnegative(), verdict: z.enum(scannerVerdicts),
  imageDigest: digest, manifestDigest: digest, databases: databases.length(requiredDatabases),
  databaseUpdatedAt: isoDate, checkedAt: isoDate, expiresAt: isoDate,
});

/** Carry only a complete reply that passed the scanner's strict wire schema. */
type ScanReply = z.infer<typeof resultSchema>;


/** Stop the upload when a required scanner check fails. */
function requireScan(condition: boolean | string | undefined): asserts condition
{
  if (!condition) {
    throw new FileUnavailable(FileDependency.Scanner);
  }
}

/** Warn about an overdue list only when a verified scan found no malware. */
function uploadVerdict(verdict: ScanReply['verdict'], ageMs: number): ScanVerdict
{
  if (verdict === FileScanResult.Infected)
    return FileScanResult.Infected;
  if (ageMs >= maximumListAgeMs)
    return FileScanResult.Outdated;
  return FileScanResult.Clean;
}

/** Check which lists the installation currently approves for scanning. */
async function approvedManifests(settings: ScannerSettings)
{
  try {
    if (settings.approvedManifestFile === undefined) {
      return [digest.parse(settings.manifestDigest)];
    }
    const contents = await readFile(settings.approvedManifestFile, 'utf8');
    const lines = contents.trimEnd();
    const entries = lines.split('\n');
    return approvedDigests.parse(entries);
  } catch {
    // Keep file paths and parser details out of upload refusals.
    throw new FileUnavailable(FileDependency.Scanner);
  }
}

/** Let the deadline stop a scan even if a file or network operation has stalled. */
function scanCancellation(signal: AbortSignal): Promise<never>
{
  /** Reject the waiting operation when the scan is cancelled. */
  function aborted(
    _resolve: (value: PromiseLike<never>) => void,
    reject: (error: Error) => void,
  )
  {
    /** Expose the same fixed failure for a cancelled scan. */
    function fail()
    {
      reject(new FileUnavailable(FileDependency.Scanner));
    }
    signal.addEventListener('abort', fail, { once: true });
  }
  return new Promise<never>(aborted);
}

/** Require all three ClamAV databases and check when each was built. */
function checkDatabases(result: ScanReply, updated: number): void
{
  const names = new Set<string>();
  for (const database of result.databases) {
    const [name] = database.file.split('.');
    if (name)
      names.add(name);
    requireScan(Date.parse(database.builtAt) <= updated);
  }
  requireScan(names.size === requiredDatabases);
}

/** Bind the scan to these bytes and check its approval again before storage. */
export async function scanFile(
  settings: ScannerSettings,
  bytes: Buffer,
  binding: UploadBinding,
): Promise<() => Promise<ScanVerdict>>
{
  const controller = new AbortController();
  /** Stop outstanding work when the scan deadline expires. */
  function expire()
  {
    controller.abort();
  }
  const timer = setTimeout(expire, scanDeadlineMs);
  const started = Date.now();
  const elapsedStart = performance.now();
  const input = { ...binding, purpose: ScannerPurpose.Upload, requestId: randomUUID(),
    sha256: hash(bytes), byteCount: bytes.length };
  /** Identify the upload and obtain a scan for these exact bytes. */
  async function prepare()
  {
    requireScan(settings.url && settings.caFile && settings.privateKeyPath && settings.issuer);
    await approvedManifests(settings);
    requireScan(binding.silo === settings.silo && bytes.length <= maximumFileBytes);
    const url = new URL(settings.url);
    requireScan(url.protocol === scanProtocol && !url.username && !url.password &&
      !url.search && !url.hash && url.pathname === uploadPath);
    const ca = await readFile(settings.caFile);
    requireScan(ca.length > 0);
    const scannerIdentity = { service: ScannerService.Server, silo: settings.silo };
    const tokenOptions = { privateKeyPath: settings.privateKeyPath,
      issuer: settings.issuer, scannerIdentity };
    const issuer = await tokenIssuer(tokenOptions);
    const passRequest = { purpose: input.purpose, requestId: input.requestId };
    const issued = await issuer.scanner(passRequest);
    controller.signal.throwIfAborted();
    const headers = { authorization: `Bearer ${issued.value}`, expect: '100-continue',
      'content-type': 'application/octet-stream', 'content-length': bytes.length,
      'x-scan-silo': input.silo, 'x-scan-purpose': input.purpose,
      'x-scan-request-id': input.requestId, 'x-scan-file-id': input.fileId,
      'x-scan-sha256': input.sha256 };
    const options = { method: 'POST', ca, headers, signal: controller.signal, agent: false as const,
      rejectUnauthorized: true, minVersion: 'TLSv1.2' as const };
    const result = await exchange(url, options, bytes);
    requireScan(performance.now() - elapsedStart < scanDeadlineMs && Date.now() - started < scanDeadlineMs);
    /** Check the result against the current approval list and expiry time. */
    async function validate()
    {
      // Read the mounted file again after the reply and at final admission.
      const manifests = await approvedManifests(settings);
      const now = Date.now();
      const checked = Date.parse(result.checkedAt);
      const expires = Date.parse(result.expiresAt);
      const updated = Date.parse(result.databaseUpdatedAt);
      // Keep expiry bounded even if wall time moves backwards.
      requireScan(performance.now() - elapsedStart < expires - started);
      requireScan(now >= started && checked <= now && updated <= checked &&
        expires > now && expires <= checked + maximumVerdictAgeMs && expires <= issued.expiresAt);
      checkDatabases(result, updated);
      requireScan(manifests.includes(result.manifestDigest));
      requireScan(result.silo === input.silo &&
        result.requestId === input.requestId && result.fileId === input.fileId &&
        result.sha256 === input.sha256 && result.byteCount === input.byteCount &&
        bytes.length === input.byteCount && hash(bytes) === input.sha256);
      return uploadVerdict(result.verdict, now - updated);
    }
    await validate();
    return validate;
  }
  try {
    const checks = prepare();
    const cancellation = scanCancellation(controller.signal);
    return await Promise.race([checks, cancellation]);
  } catch {
    // Discard service replies, credentials and parser details at this boundary.
    throw new FileUnavailable(FileDependency.Scanner);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** Send the file over HTTPS and accept only a bounded reply. */
function exchange(
  url: URL,
  options: Parameters<typeof request>[1],
  bytes: Buffer,
): Promise<ScanReply>
{
  /** Wait for the service to accept the headers before sending the contents. */
  function send(resolve: (value: ScanReply) => void, reject: (error: Error) => void)
  {
    const client = request(url, options);
    let continued = false;
    /** Close the request without exposing the service error. */
    function fail()
    {
      client.destroy();
      reject(new FileUnavailable(FileDependency.Scanner));
    }
    /** Send the bytes only after the scanner has agreed to receive them. */
    function continueUpload()
    {
      continued = true;
      client.end(bytes);
    }
    /** Check the reply status and format before collecting any data. */
    function response(reply: IncomingMessage)
    {
      if (!continued || reply.statusCode !== 200 ||
          reply.headers['content-type'] !== replyFormat) {
        fail();
        return;
      }
      const chunks: Buffer[] = [];
      let count = 0;
      /** Stop the transfer if the reply grows beyond the permitted size. */
      function read(chunk: Buffer)
      {
        count += chunk.length;
        if (count > maximumReplyBytes) {
          fail();
          return;
        }
        chunks.push(chunk);
      }
      /** Parse only a complete scanner reply. */
      function end()
      {
        try {
          requireScan(reply.complete && count <= maximumReplyBytes);
          const body = Buffer.concat(chunks);
          const result = resultSchema.parse(JSON.parse(body.toString()));
          resolve(result);
        } catch {
          fail();
        }
      }
      reply.on('data', read);
      reply.once('end', end);
      reply.once('error', fail);
    }
    client.once('continue', continueUpload);
    client.once('response', response);
    client.once('error', fail);
    client.flushHeaders();
  }
  return new Promise<ScanReply>(send);
}
