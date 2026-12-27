/** @file Bind every upload to a verified scan of the same bytes in the same silo. */
import { maximumFileBytes } from '@opencrane/events-files';
import { FileScanResult } from '@opencrane/events-files/names';
import { sha256Hex as hash } from '@opencrane/events-digest';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { z } from 'zod';
import type { ScanVerdict } from './scan.types.ts';
import { FileUnavailable } from '@opencrane/files/refusals';

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
// Allow one serving scanner and its replacement during a rolling update.
const approvedDigests = z.array(digest).min(1).max(2);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const date = z.iso.datetime();
const database = z.strictObject({
  file: z.string().regex(/^(main|daily|bytecode)\.(cvd|cld)$/u),
  sha256, version: z.int().positive(), builtAt: date,
});
// Only this client decides when the approved list is out of date.
const scannerVerdicts = [FileScanResult.Clean, FileScanResult.Infected] as const;
const maximumListAgeMs = 24 * 60 * 60 * 1_000;
const resultSchema = z.strictObject({
  purpose: z.literal('upload'), silo: z.string(), requestId: z.uuid(), fileId: z.string(),
  sha256, byteCount: z.int().nonnegative(), verdict: z.enum(scannerVerdicts),
  imageDigest: digest, manifestDigest: digest, databases: z.array(database).length(3),
  databaseUpdatedAt: date, checkedAt: date, expiresAt: date,
});
/** Carry only a complete reply that passed the scanner's strict wire schema. */
type ScanReply = z.infer<typeof resultSchema>;

interface ScannerSettings {
  url: string | undefined;
  caFile: string | undefined;
  privateKeyPath: string | undefined;
  issuer: string | undefined;
  manifestDigest?: string | undefined;
  approvedManifestFile?: string | undefined;
  silo: string;
}
interface UploadBinding { silo: string; fileId: string }

/** Stop the upload when a required scanner check fails. */
function requireScan(condition: boolean | string | undefined): asserts condition {
  if (!condition) {
    throw new FileUnavailable('scanner');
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
async function approvedManifests(settings: ScannerSettings) {
  try {
    if (settings.approvedManifestFile === undefined) {
      return [digest.parse(settings.manifestDigest)];
    }
    const contents = await readFile(settings.approvedManifestFile, 'utf8');
    const text = contents.trimEnd();
    return approvedDigests.parse(text.split('\n'));
  } catch {
    // Keep file paths and parser details out of upload refusals.
    throw new FileUnavailable('scanner');
  }
}

/** Bind the scan to these bytes and check its approval again before storage. */
export async function scanFile(settings: ScannerSettings, bytes: Buffer, binding: UploadBinding) {
  const controller = new AbortController();
  /** Stop outstanding work when the scan deadline expires. */
  function expire() {
    controller.abort();
  }
  const timer = setTimeout(expire, 60000);
  const started = Date.now();
  const elapsedStart = performance.now();
  const input = { ...binding, purpose: 'upload' as const, requestId: randomUUID(),
    sha256: hash(bytes), byteCount: bytes.length };
  /** Send bytes only to the configured scanner with an approved release. */
  /** Identify the upload and obtain a scan for these exact bytes. */
  async function prepare() {
    requireScan(settings.url && settings.caFile && settings.privateKeyPath && settings.issuer);
    await approvedManifests(settings);
    requireScan(binding.silo === settings.silo && bytes.length <= maximumFileBytes);
    const url = new URL(settings.url);
    requireScan(url.protocol === 'https:' && !url.username && !url.password &&
      !url.search && !url.hash && url.pathname === '/scan/upload');
    const ca = await readFile(settings.caFile);
    requireScan(ca.length > 0);
    const scannerIdentity = { service: 'server' as const, silo: settings.silo };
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
    requireScan(performance.now() - elapsedStart < 60000 && Date.now() - started < 60000);
    /** Check the original pass, bytes and scan time again after the access check. */
    /** Check the result against the current approval list and expiry time. */
    async function validate() {
      // Read the mounted file again after the reply and at final admission.
      const manifests = await approvedManifests(settings);
      const now = Date.now();
      const checked = Date.parse(result.checkedAt);
      const expires = Date.parse(result.expiresAt);
      const updated = Date.parse(result.databaseUpdatedAt);
      // Keep expiry bounded even if wall time moves backwards.
      requireScan(performance.now() - elapsedStart < expires - started);
      requireScan(now >= started && checked <= now && updated <= checked &&
        expires > now && expires <= checked + 120000 && expires <= issued.expiresAt);
      const names = new Set<string>();
      for (const database of result.databases) {
        names.add(database.file.split('.')[0]!);
        requireScan(Date.parse(database.builtAt) <= updated);
      }
      requireScan(names.size === 3);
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
  /** Reject the waiting operation when the scan is cancelled. */
  function aborted(
    _resolve: (value: PromiseLike<never>) => void,
    reject: (error: Error) => void,
  )
  {
    /** Expose the same fixed failure for a cancelled scan. */
    function fail() {
      reject(new FileUnavailable('scanner'));
    }
    controller.signal.addEventListener('abort', fail, { once: true });
  }
  try {
    return await Promise.race([prepare(), new Promise<never>(aborted)]);
  } catch {
    // Discard service replies, credentials and parser details at this boundary.
    throw new FileUnavailable('scanner');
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
    function fail() {
      client.destroy();
      reject(new FileUnavailable('scanner'));
    }
    /** Send the bytes only after the scanner has agreed to receive them. */
    function continueUpload() {
      continued = true;
      client.end(bytes);
    }
    /** Check the reply status and format before collecting any data. */
    function response(reply: import('node:http').IncomingMessage) {
      if (!continued || reply.statusCode !== 200 ||
          reply.headers['content-type'] !== 'application/json') {
        fail();
        return;
      }
      const chunks: Buffer[] = [];
      let count = 0;
      /** Stop the transfer if the reply grows beyond the permitted size. */
      function read(chunk: Buffer) {
        count += chunk.length;
        if (count > 4096) {
          fail();
          return;
        }
        chunks.push(chunk);
      }
      /** Parse only a complete scanner reply. */
      function end() {
        try {
          requireScan(reply.complete && count <= 4096);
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
