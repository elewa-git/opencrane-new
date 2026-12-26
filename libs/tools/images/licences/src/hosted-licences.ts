/** @file Check the verified local image against the operator's package and licence review. */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { sha256Hex as digest } from '@opencrane/events-digest';
import { HostedImageVerdict } from '@opencrane/events-tools-images';
import { messageJsonSchema } from '@opencrane/protocol-json';
import {
  blob, blobPrefix, HostedImageRefusal, manifestFormat, maximumScannerOutputBytes, scannerTimeoutMs,
} from '@opencrane/tools-images-contracts/settings';
import type { RunImageTool } from '@opencrane/tools-images-contracts/scan';
import { currentHostedVerification, verifyHostedImage } from '@opencrane/tools-images-verification';
import type {
  PublisherRequest, PublisherTrust, RegistryRead,
} from '@opencrane/tools-images-verification/types';

const fileNotFound = 'ENOENT';
const scannerUnavailable = 'scanner_unavailable';
const items = z.array(messageJsonSchema);
const inventorySchema = z.object({ artifacts: items });
const reviewEvidence = z.object({ artifacts: items.optional() });
const reviewSchema = z.object({ evidence: reviewEvidence });

const privateFile = { mode: 0o600 };
const cleanupOptions = { recursive: true, force: true };
const gatePath = fileURLToPath(new URL('./hosted-licences.py', import.meta.url));
const pinnedSyftDigest = 'd46a9a61a6ae3d367f0a03748c5e9c59253e586c4388ab26ddcacebc2efa0d92';
type InventoryEvidence = {
  imageDigest: string;
  platform: string;
  sbomDigest: string;
  packageCount: number;
};
type ScanInventory<Reply> = (sbom: Buffer, evidence: InventoryEvidence) => Promise<Reply>;
type Options = {
  cosign: string;
  syft: string;
  osiPath: string;
  reviewPath: string;
  run: RunImageTool;
};

/** Distinguish an absent licence review from an unreadable one. */
async function readReview(path: string)
{
  try {
    return await readFile(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === fileNotFound) {
      return undefined;
    }
    throw error;
  }
}

/** Identify packages the reviewer listed outside the scanner inventory. */
function hasSupplementaryPackages(review: Buffer)
{
  const reviewed = reviewSchema.parse(JSON.parse(review.toString('utf8')));
  return Boolean(reviewed.evidence.artifacts?.length);
}

/** Rebuild the verified image layout in a private directory for Syft. */
async function stageImage(directory: string, blobs: Map<string, Buffer>, imageDigest: string)
{
  const blobDirectory = join(directory, 'blobs', 'sha256');
  const directoryOptions = { recursive: true };
  await mkdir(blobDirectory, directoryOptions);
  for (const [name, bytes] of blobs) {
    await writeFile(join(blobDirectory, name), bytes, privateFile);
  }
  const manifest = blobs.get(imageDigest)!;
  const index = { schemaVersion: 2, manifests: [{
    mediaType: manifestFormat,
    digest: blobPrefix + imageDigest, size: manifest.length,
  }] };
  await writeFile(join(directory, 'index.json'), JSON.stringify(index));
  await writeFile(join(directory, 'oci-layout'), '{"imageLayoutVersion":"1.0.0"}');
}

/** Check a private copy of Syft before using it to scan the image. */
async function stagePinnedScanner(source: string, directory: string)
{
  const scannerBytes = await readFile(source);
  const scannerPath = join(directory, 'syft');
  // Run the private copy so a later change to the supplied path cannot replace Syft.
  await writeFile(scannerPath, scannerBytes, { mode: 0o700 });
  const stagedScannerBytes = await readFile(scannerPath);
  if (digest(stagedScannerBytes) !== pinnedSyftDigest) {
    throw new Error('Scanner unavailable');
  }
  return scannerPath;
}

/** Retain the verified image bytes so later checks do not fetch a different copy. */
function captureImage(read: RegistryRead)
{
  const blobs = new Map<string, Buffer>();
  /** Keep the exact image bytes that passed verification for the licence checks. */
  async function capture(repository: string, resource: string, signal: AbortSignal)
  {
    const received = await read(repository, resource, signal);
    const bytes = Buffer.from(received);
    // Retain the same copy the verifier reads; never fetch candidate bytes a second time.
    if (blob.test(resource)) {
      blobs.set(resource.slice(blobPrefix.length), bytes);
    }
    return bytes;
  }
  return { blobs, capture };
}

/** Check the verified image against the operator’s review and licence policy. */
export async function inspectHostedLicences<Extra = never>(
  request: PublisherRequest,
  trust: Partial<PublisherTrust>,
  read: RegistryRead,
  options: Options,
  onSbom?: ScanInventory<Extra>,
)
{
  const { blobs, capture } = captureImage(read);
  const verification = await verifyHostedImage(
    request, trust, capture, options.cosign, options.run,
  );
  if (verification.verdict !== HostedImageVerdict.Pass) {
    return verification;
  }
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'hosted-licences-'));
    const imageDirectory = join(directory, 'image');
    await stageImage(imageDirectory, blobs, verification.evidence.imageDigest);
    const review = await readReview(options.reviewPath);
    if (!review) {
      return { verdict: HostedImageVerdict.Fail, reasonCode: HostedImageRefusal.Licence } as const;
    }
    const reviewPath = join(directory, 'review.json');
    await writeFile(reviewPath, review, privateFile);
    const scannerConfig = join(directory, 'syft.json');
    await writeFile(scannerConfig, '{}');
    const environment = { HOME: directory, TMPDIR: directory, PATH: '/usr/bin:/bin',
      SYFT_CHECK_FOR_APP_UPDATE: 'false', SYFT_PARALLELISM: '1' };
    const processOptions = { cwd: directory, env: environment,
      timeout: scannerTimeoutMs, maxBuffer: maximumScannerOutputBytes };
    // Read notices without extracting or executing any candidate file before invoking Syft.
    const gateArguments = [gatePath, imageDirectory, reviewPath, options.osiPath];
    const preflight = await options.run('python3', gateArguments, processOptions);
    if (preflight.stdout.trim() !== HostedImageVerdict.Pass) {
      return { verdict: HostedImageVerdict.Fail, reasonCode: HostedImageRefusal.Licence } as const;
    }
    const scannerPath = await stagePinnedScanner(options.syft, directory);
    const scannerArguments = ['scan', `oci-dir:${imageDirectory}`, '--scope', 'all-layers',
      '--config', scannerConfig, '-o', 'syft-json'];
    const scanned = await options.run(scannerPath, scannerArguments, processOptions);
    const sbomPath = join(directory, 'sbom.json');
    await writeFile(sbomPath, scanned.stdout, privateFile);
    const checkedArguments = [...gateArguments, sbomPath];
    const result = await options.run('python3', checkedArguments, processOptions);
    if (result.stdout.trim() !== HostedImageVerdict.Pass) {
      return { verdict: HostedImageVerdict.Fail, reasonCode: HostedImageRefusal.Licence } as const;
    }
    if (!currentHostedVerification(verification.evidence, request, trust)) {
      return { verdict: HostedImageVerdict.Fail, reasonCode: HostedImageRefusal.Signature } as const;
    }
    const evidence = { ...verification.evidence, sbomDigest: digest(scanned.stdout),
      reviewDigest: digest(review) };
    if (onSbom) {
      // Syft's SBOM is the scanner input. Refuse reviewed packages absent from that input.
      if (hasSupplementaryPackages(review)) {
        return { verdict: HostedImageVerdict.Fail, reasonCode: HostedImageRefusal.Licence } as const;
      }
      const document = inventorySchema.parse(JSON.parse(scanned.stdout));
      const packageCount = document.artifacts.length;
      const checked = await onSbom(Buffer.from(scanned.stdout), { ...evidence, packageCount });
      if (!currentHostedVerification(verification.evidence, request, trust)) {
        return { verdict: HostedImageVerdict.Fail, reasonCode: HostedImageRefusal.Signature } as const;
      }
      return checked;
    }
    return { verdict: HostedImageVerdict.Pass, evidence } as const;
  } catch {
    // Keep subprocess output and package data out of errors, logs and receipts.
    return { verdict: HostedImageVerdict.Unavailable, reasonCode: scannerUnavailable } as const;
  } finally {
    if (directory)
      await rm(directory, cleanupOptions);
  }
}
