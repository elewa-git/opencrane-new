/** @file Check layer coverage and hold the original clean proof for the Ops writer. */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';
import { z } from 'zod';

import { sha256Hex as hash } from '@opencrane/events-digest';
import { HostedImageVerdict } from '@opencrane/events-tools-images';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import { hostedAdmissionSchema } from '@opencrane/protocol/integrations';
import { messageJsonSchema } from '@opencrane/protocol-json';
import {
  attemptSchema,
  blob,
  blobPrefix,
  configurationSchema,
  digest,
  imageConfigSchema,
  LayerFormat,
  MalwareVerdict,
  manifestFormat,
  manifestSchema,
  manifestVersion,
  maximumDescriptorBytes,
  maximumImageBytes,
  maximumLayerBytes,
  maximumPartBytes,
} from '@opencrane/tools-images-contracts/settings';
import type { AuthenticatedImageEvidence, Inputs } from '@opencrane/tools-images-contracts/scan';
import type { Attempt } from '@opencrane/tools-images-contracts/settings/types';
import { scanImagePart } from '@opencrane/tools-images-malware/client';

const checking = hostedAdmissionSchema.shape.status.enum.checking;
const scanError = 'Image scan unavailable';
const scanUnavailable = 'image_scan_unavailable';
const walkDeadlineMs = 600_000;
const maximumWalkOutputBytes = 8 * 1024 * 1024;
const maximumFiles = 50_000;
const platforms = attemptSchema.shape.platform.options;
const blobDigest = configurationSchema.shape.scanner.shape.imageDigest;
const integer = z.int();
const byteCount = integer.nonnegative();
const imageManifest = manifestSchema.extend({
  schemaVersion: z.literal(manifestVersion),
  mediaType: z.literal(manifestFormat),
  config: z.object({ digest: blobDigest, size: byteCount }),
});
// Retain the existing string conversion before checking the exact platform.
const platformField = messageJsonSchema.pipe(z.coerce.string());
const imageConfig = imageConfigSchema.extend({ os: platformField, architecture: platformField });
const fileSchema = z.object({ name: z.string(), sha256: attemptSchema.shape.imageDigest, byteCount });
const walkedFiles = z.array(fileSchema);

type PreparedImage = Awaited<ReturnType<Inputs['prepareImage']>>;
type ScannerSettings = Awaited<ReturnType<Inputs['readSettings']>>;
type Admission = z.output<typeof hostedAdmissionSchema>;
type SavedAttempt = Attempt & { status: Admission['status'] };
type SuppliedLayer = PreparedImage['layers'][number];
type Layer = { mediaType: string; diffId: string };
type FilePart = z.output<typeof fileSchema>;
type CandidateProof = Omit<AuthenticatedImageEvidence, 'malware'> & {
  malware: AuthenticatedImageEvidence['malware'] | undefined;
};

type PartValidator = Awaited<ReturnType<typeof scanImagePart>>;
type PartVerdict = ReturnType<PartValidator>;
type PartFacts = PartValidator['evidence'];
type CheckPart = ((
  bytes: Buffer,
  binding: ReturnType<typeof bindingFor>,
  settings: ScannerSettings,
) => PartVerdict) & { evidence?: PartFacts };
type ScanPart = (...parameters: Parameters<typeof scanImagePart>) => Promise<CheckPart>;
type CheckedPart = { validate: CheckPart; bytes: Buffer };
type CheckedWalk = Readonly<Pick<PreparedImage, 'imageDigest' | 'platform'> & {
  verdict: PartVerdict;
  fileCount: number;
  layerDigests: string[];
  malware: ReturnType<typeof malwareReceipt>;
  validate: (image: PreparedImage, settings: ScannerSettings) => Promise<PartVerdict>;
}>;
const authenticatedScans = new WeakSet<CandidateProof>();

/** Accept only the exact proof registered by a clean scan in this process. */
export function hasAuthenticatedImageEvidence(
  value: AuthenticatedImageEvidence | undefined,
): value is AuthenticatedImageEvidence
{
  return typeof value === 'object' && value !== null && authenticatedScans.has(value);
}

const execute = promisify(execFile);
const walker = fileURLToPath(new URL('./image-walk.py', import.meta.url));
const unavailable = Object.freeze({
  verdict: MalwareVerdict.Unavailable,
  reasonCode: scanUnavailable,
});
const layerTypes = new Set<string>([LayerFormat.Tar, LayerFormat.Gzip]);
const privateFile = { mode: 0o600 };

/** Refuse invalid image data without exposing the private image contents. */
function requireImage(condition: boolean): asserts condition
{
  if (!condition)
    throw new Error(scanError);
}

/** Check the attempt identifiers and bound both files before reading their contents. */
function checkImageDescriptors(image: PreparedImage)
{
  requireImage(image && digest.test(image.imageDigest) &&
    platforms.includes(image.platform) &&
    recordIdPattern.test(image.silo) && recordIdPattern.test(image.serverId) &&
    Number.isSafeInteger(image.attemptId) && image.attemptId > 0);
  requireImage(Buffer.isBuffer(image.manifest) && Buffer.isBuffer(image.config) &&
    image.manifest.length <= maximumDescriptorBytes && image.config.length <= maximumDescriptorBytes &&
    hash(image.manifest) === image.imageDigest);
}

/** Check the manifest, configuration and every layer before unpacking files. */
function imageIdentity(image: PreparedImage)
{
  checkImageDescriptors(image);
  const manifest = imageManifest.parse(JSON.parse(image.manifest.toString()));
  const config = imageConfig.parse(JSON.parse(image.config.toString()));
  requireImage(manifest.config.digest === blobPrefix + hash(image.config) &&
    manifest.config.size === image.config.length &&
    `${config.os}/${config.architecture}` === image.platform);
  requireImage(config.rootfs.diff_ids.length === manifest.layers.length &&
    Array.isArray(image.layers) && image.layers.length === manifest.layers.length);
  let total = 0;
  const layers: Layer[] = [];
  for (let index = 0; index < image.layers.length; index++) {
    const supplied = image.layers[index]!;
    const descriptor = manifest.layers[index]!;
    requireImage(Buffer.isBuffer(supplied.bytes) && supplied.bytes.length <= maximumLayerBytes);
    total += supplied.bytes.length;
    requireImage(total <= maximumImageBytes && layerTypes.has(descriptor.mediaType) &&
      supplied.mediaType === descriptor.mediaType && supplied.digest === descriptor.digest &&
      supplied.bytes.length === descriptor.size && blob.test(descriptor.digest) &&
      blobPrefix + hash(supplied.bytes) === descriptor.digest &&
      supplied.diffId === config.rootfs.diff_ids[index] && blob.test(supplied.diffId!));
    layers.push({ mediaType: descriptor.mediaType, diffId: supplied.diffId! });
  }
  return layers;
}

/** Refuse a result if the caller has replaced the image or any of its parts. */
function sameImage(current: PreparedImage, original: ReturnType<typeof identitySnapshot>)
{
  requireImage(current.imageDigest === original.imageDigest &&
    current.platform === original.platform && current.silo === original.silo &&
    current.serverId === original.serverId && current.attemptId === original.attemptId &&
    hash(current.manifest) === original.manifestHash &&
    hash(current.config) === original.configHash);
  requireImage(current.layers.length === original.layerHashes.length);
  for (let index = 0; index < current.layers.length; index++) {
    requireImage(hash(current.layers[index]!.bytes) === original.layerHashes[index]);
  }
}

/** Hash each supplied layer before releasing control to the scanner. */
function layerHash(layer: SuppliedLayer)
{
  return hash(layer.bytes);
}

/** Preserve manifest order when recording the checked layer identifiers. */
function layerDigest(layer: SuppliedLayer)
{
  return layer.digest;
}

/** Keep the original digests for the final check after scanning. */
function identitySnapshot(image: PreparedImage)
{
  return { imageDigest: image.imageDigest, platform: image.platform, silo: image.silo,
    serverId: image.serverId, attemptId: image.attemptId,
    manifestHash: hash(image.manifest), configHash: hash(image.config),
    layerHashes: image.layers.map(layerHash) };
}

/** Retain the scanner settings that must still match when using the receipt. */
function scannerSnapshot(settings: ScannerSettings)
{
  requireImage(settings && blob.test(settings.imageDigest) && blob.test(settings.manifestDigest));
  // Preserve field order and take a copy so later changes to the caller's settings are visible.
  const fields = Object.entries(settings);
  return structuredClone(fields);
}

/** Name the image and attempt that each scanner reply must match. */
function bindingFor(image: PreparedImage)
{
  return { silo: image.silo, serverId: image.serverId, attemptId: image.attemptId,
    platform: image.platform, targetImageDigest: image.imageDigest };
}

/** Combine current file checks from a single scanner database into one receipt. */
export function malwareReceipt(parts: CheckedPart[])
{
  if (parts.length === 0)
    return;
  const first = parts[0]!.validate.evidence;
  if (!first)
    return;
  const facts: PartFacts[] = [];
  let checkedAt = first.checkedAt;
  let expiresAt = first.expiresAt;
  let databaseUpdatedAt = first.databaseUpdatedAt;
  for (const part of parts) {
    const fact = part.validate.evidence;
    if (!fact || fact.verdict !== MalwareVerdict.Clean ||
        fact.imageDigest !== first.imageDigest ||
        fact.manifestDigest !== first.manifestDigest)
      return;
    facts.push(fact);
    if (fact.checkedAt > checkedAt)
      checkedAt = fact.checkedAt;
    if (fact.expiresAt < expiresAt)
      expiresAt = fact.expiresAt;
    if (fact.databaseUpdatedAt < databaseUpdatedAt) {
      databaseUpdatedAt = fact.databaseUpdatedAt;
    }
  }
  if (Date.parse(expiresAt) <= Date.parse(checkedAt))
    return;
  return { verdict: HostedImageVerdict.Pass, checkedAt, expiresAt, databaseUpdatedAt,
    engineVersion: first.imageDigest, databaseDigest: first.manifestDigest.slice(blobPrefix.length),
    reportDigest: hash(Buffer.from(JSON.stringify(facts))) } as const;
}

/** Place the checked layers in the private directory for the archive reader. */
async function stage(directory: string, image: PreparedImage, layers: Layer[], signal: AbortSignal)
{
  await writeFile(join(directory, 'layers.json'), JSON.stringify(layers), privateFile);
  for (let index = 0; index < image.layers.length; index++) {
    signal.throwIfAborted();
    await writeFile(join(directory, `layer-${index}`), image.layers[index]!.bytes, privateFile);
  }
}

/** Run the bounded archive reader and return its inventory of regular files. */
async function extract(directory: string, signal: AbortSignal)
{
  const args = [walker, directory];
  const options = { timeout: walkDeadlineMs, maxBuffer: maximumWalkOutputBytes,
    signal, env: { PATH: '/usr/bin:/bin', PYTHONDONTWRITEBYTECODE: '1' } };
  const output = await execute('python3', args, options);
  const files = walkedFiles.parse(JSON.parse(output.stdout));
  return files;
}

/** Refuse missing or repeated file numbers before accepting the combined result. */
export function checkImagePartCoverage(files: FilePart[], expectedCount = files?.length)
{
  requireImage(Array.isArray(files) && Number.isSafeInteger(expectedCount) &&
    expectedCount > 0 && expectedCount <= maximumFiles && files.length === expectedCount);
  for (let index = 0; index < files.length; index++) {
    const file = files[index]!;
    // Require the walk's original order so a repeated or skipped file cannot count twice.
    requireImage(file && file.name === `part-${index}` && digest.test(file.sha256) &&
      Number.isSafeInteger(file.byteCount) && file.byteCount >= 0 &&
      file.byteCount <= maximumPartBytes);
  }
  return files.length;
}

/** Require a complete registration or retry before comparing it with the supplied image. */
function checkAttemptFields(attempt: SavedAttempt)
{
  requireImage(recordIdPattern.test(attempt.silo) &&
    recordIdPattern.test(attempt.serverId) &&
    Number.isSafeInteger(attempt.attemptId) && attempt.attemptId > 0 &&
    digest.test(attempt.imageDigest) &&
    platforms.includes(attempt.platform));
}

/** Require the requested attempt to match both the prepared image and the silo. */
function exactAttempt(attempt: SavedAttempt, image: PreparedImage, settings: ScannerSettings)
{
  requireImage(Boolean(attempt && attempt.status === checking && image && settings));
  checkAttemptFields(attempt);
  requireImage(attempt.silo === image.silo && attempt.silo === settings.silo &&
    attempt.serverId === image.serverId && attempt.attemptId === image.attemptId &&
    attempt.imageDigest === image.imageDigest && attempt.platform === image.platform);
}

/** Register proof only when the real scanner checks the exact saved attempt. */
export async function scanHostedImageAttempt(
  attempt: SavedAttempt,
  image: PreparedImage,
  settings: ScannerSettings,
  scanPart: ScanPart = scanImagePart,
  signal?: AbortSignal,
)
{
  try {
    exactAttempt(attempt, image, settings);
    const originalAttempt = { ...attempt };
    const scan = await scanHostedImage(image, settings, scanPart, signal);
    if (scan.verdict === MalwareVerdict.Unavailable)
      return scan;
    const result = scan;
    exactAttempt(attempt, image, settings);
    await result.validate(image, settings);
    /** Check that the original identity and verdict still apply at the point of use. */
    async function validate(
      currentAttempt: SavedAttempt,
      currentImage: PreparedImage,
      currentSettings: ScannerSettings,
    )
    {
      try {
        exactAttempt(currentAttempt, currentImage, currentSettings);
        exactAttempt(originalAttempt, currentImage, currentSettings);
        return await result.validate(currentImage, currentSettings);
      } catch {
        throw new Error(scanError);
      }
    }
    const checkedResult = { ...result, silo: attempt.silo, serverId: attempt.serverId,
      attemptId: attempt.attemptId, validate };
    if (scanPart === scanImagePart && result.verdict === MalwareVerdict.Clean && result.malware) {
      Object.freeze(checkedResult.malware);
      Object.freeze(checkedResult);
      authenticatedScans.add(checkedResult);
    }
    return checkedResult;
  } catch {
    return unavailable;
  }
}

/** Recheck each saved response before allowing the worker to use its verdict. */
function checkSavedParts(
  validations: CheckedPart[],
  binding: ReturnType<typeof bindingFor>,
  currentSettings: ScannerSettings,
)
{
  let currentVerdict: PartVerdict = MalwareVerdict.Clean;
  for (const part of validations) {
    const verdict = part.validate(part.bytes, binding, currentSettings);
    requireImage(verdict === MalwareVerdict.Clean || verdict === MalwareVerdict.Infected);
    if (verdict === MalwareVerdict.Infected)
      currentVerdict = MalwareVerdict.Infected;
  }
  return currentVerdict;
}

/** Scan every regular file and remove scratch files before returning a verdict. */
export async function scanHostedImage(
  image: PreparedImage,
  settings: ScannerSettings,
  scanPart: ScanPart = scanImagePart,
  signal?: AbortSignal,
)
{
  let outcome: CheckedWalk | typeof unavailable;
  let directory: string | undefined;
  const controller = new AbortController();
  /** Propagate caller cancellation to this scan and its pending operations. */
  function cancel()
  {
    controller.abort();
  }
  const timer = setTimeout(cancel, walkDeadlineMs);
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted)
    cancel();
  try {
    controller.signal.throwIfAborted();
    const layers = imageIdentity(image);
    const scannerBinding = scannerSnapshot(settings);
    const original = identitySnapshot(image);
    directory = await mkdtemp(join(tmpdir(), 'hosted-image-scan-'));
    await stage(directory, image, layers, controller.signal);
    const files = await extract(directory, controller.signal);
    const requiredPartCount = checkImagePartCoverage(files);
    const binding = bindingFor(image);
    const validations: CheckedPart[] = [];
    let infected = false;
    for (const file of files) {
      controller.signal.throwIfAborted();
      const bytes = await readFile(join(directory, file.name));
      requireImage(bytes.length === file.byteCount && hash(bytes) === file.sha256);
      const validate = await scanPart(settings, bytes, binding, controller.signal);
      controller.signal.throwIfAborted();
      const verdict = validate(bytes, binding, settings);
      requireImage(verdict === MalwareVerdict.Clean || verdict === MalwareVerdict.Infected);
      if (verdict === MalwareVerdict.Infected)
        infected = true;
      validations.push({ validate, bytes });
    }
    requireImage(validations.length === requiredPartCount);
    const malware = malwareReceipt(validations);
    /** Check that the original identity and verdict still apply at the point of use. */
    function validate(currentImage: PreparedImage, currentSettings: ScannerSettings)
    {
      try {
        requireImage(!signal?.aborted);
        imageIdentity(currentImage);
        sameImage(currentImage, original);
        requireImage(isDeepStrictEqual(scannerSnapshot(currentSettings), scannerBinding));
        const currentVerdict = checkSavedParts(validations, binding, currentSettings);
        return Promise.resolve(currentVerdict);
      } catch {
        return Promise.reject(new Error(scanError));
      }
    }
    await validate(image, settings);
    const verdict = infected ? MalwareVerdict.Infected : MalwareVerdict.Clean;
    outcome = { verdict, imageDigest: image.imageDigest, platform: image.platform,
      fileCount: files.length, layerDigests: image.layers.map(layerDigest), malware, validate };
  } catch {
    // Discard candidate paths, bytes and scanner diagnostics at the result boundary.
    outcome = unavailable;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    if (directory) {
      try {
        await rm(directory, { recursive: true, force: true });
      } catch {
        // Keep private scratch paths out of errors returned to the caller.
        outcome = unavailable;
      }
    }
  }
  return outcome;
}
