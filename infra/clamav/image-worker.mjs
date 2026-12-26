/** @file Claim and check a hosted tool image before submitting its evidence to the private writer. */
import { AppendStatus } from '@opencrane/event-store-receipts';
import { ImageClaimStatus, MalwareVerdict } from '@opencrane/tools-images-contracts/settings';
import { readHostedAdmission, readHostedImageScanAttempt } from '@opencrane/tools-catalogue/hosted-image-reader';
import { claimHostedImageScan } from '@opencrane/tools-catalogue/image-scan';
import { writeHostedAdmission } from '../../apps/ops/src/dispatcher/images/image-admission-writer.ts';
import { hostedImageCheckedSchema } from '@opencrane/events-tools-images';
import { scanHostedImageAttempt } from '../../apps/ops/src/dispatcher/images/image-walk.ts';

const unavailable = Object.freeze({ verdict: MalwareVerdict.Unavailable, reasonCode: 'image_scan_unavailable' });

/** Fetch only the registered image and retain its proof for a second check before use. */
async function scanCurrentAttempt(store, silo, serverId, prepareImage, readSettings, signal) {
  signal?.throwIfAborted();
  // Read the saved attempt before fetching or unpacking any customer image bytes.
  const attempt = await readHostedImageScanAttempt(store, silo, serverId);
  if (!attempt) return;

  signal?.throwIfAborted();
  const image = await prepareImage(attempt, signal);
  signal?.throwIfAborted();
  const settings = await readSettings();
  const scanned = await scanHostedImageAttempt(attempt, image, settings, undefined, signal);
  if (scanned.verdict === MalwareVerdict.Unavailable) return;

  /** Check that this attempt and the scanner settings are still current after the scan. */
  async function validate() {
    signal?.throwIfAborted();
    const currentAttempt = await readHostedImageScanAttempt(store, silo, serverId);
    if (!currentAttempt) return;
    signal?.throwIfAborted();
    const currentSettings = await readSettings();
    signal?.throwIfAborted();
    const verdict = await scanned.validate(currentAttempt, image, currentSettings);
    signal?.throwIfAborted();
    return verdict;
  }
  return { attempt, scanned, validate };
}

/**
 * Report the current malware verdict privately without recording an admission decision.
 * Return unavailable if the input changed or the scan could not finish.
 */
export async function runHostedImageScan(store, silo, serverId, prepareImage,
  readSettings, signal) {
  try {
    const current = await scanCurrentAttempt(store, silo, serverId,
      prepareImage, readSettings, signal);
    if (!current) return unavailable;
    const verdict = await current.validate();
    if (verdict !== MalwareVerdict.Clean && verdict !== MalwareVerdict.Infected) return unavailable;
    return { verdict };
  } catch {
    return unavailable;
  }
}

/** Confirm the exact recorded checks after a lost reply so the worker avoids a second write. */
export async function savedResultMatches(store, silo, result) {
  const saved = await readHostedAdmission(store, silo, result.serverId);
  const expected = hostedImageCheckedSchema.safeParse(result);
  if (!expected.success) return false;
  if (!saved || saved.attemptId !== result.attemptId ||
      saved.imageDigest !== result.imageDigest || saved.platform !== result.platform) return false;
  return JSON.stringify(saved.checks) === JSON.stringify(expected.data.checks);
}

/**
 * Claim one attempt and combine its scanner proof with the three independent image checks.
 * Leave the job pending unless the event log confirms this attempt's result.
 */
async function writeCurrentImageCheck(store, silo, serverId, attemptId, prepareImage,
  readSettings, readIndependentChecks, signal) {
  try {
    const saved = await readHostedAdmission(store, silo, serverId);
    if (!saved || saved.attemptId !== attemptId) return { status: AppendStatus.Unavailable };
    signal?.throwIfAborted();
    if (saved.checks) return { status: AppendStatus.Appended };
    const claim = { serverId, attemptId, imageDigest: saved.imageDigest,
      platform: saved.platform };
    const ownership = await claimHostedImageScan(store, silo, claim);
    signal?.throwIfAborted();
    if (ownership.status === ImageClaimStatus.Completed) return { status: AppendStatus.Appended };
    if (ownership.status !== ImageClaimStatus.Claimed) {
      // Read a completed result after losing the claim. Never start a second scan.
      const current = await readHostedAdmission(store, silo, serverId);
      if (current && current.attemptId === attemptId &&
          current.imageDigest === saved.imageDigest &&
          current.platform === saved.platform && current.checks) {
        return { status: AppendStatus.Appended };
      }
      return { status: AppendStatus.Unavailable };
    }
    const current = await scanCurrentAttempt(store, silo, serverId,
      prepareImage, readSettings, signal);
    if (!current || current.attempt.attemptId !== attemptId ||
        current.scanned.verdict !== MalwareVerdict.Clean || !current.scanned.malware) {
      return { status: AppendStatus.Unavailable };
    }
    const checks = await readIndependentChecks(current.attempt, signal);
    if (!checks?.signature || !checks.licence || !checks.vulnerability) {
      return { status: AppendStatus.Unavailable };
    }
    const result = { serverId, attemptId: current.attempt.attemptId,
      imageDigest: current.attempt.imageDigest, platform: current.attempt.platform,
      checks: { signature: checks.signature, licence: checks.licence,
        vulnerability: checks.vulnerability, malware: current.scanned.malware } };
    signal?.throwIfAborted();
    /** Recheck the original scanner proof just before the writer accepts its receipt. */
    async function validateEvidence() {
      const verdict = await current.validate();
      return { verdict, malware: current.scanned.malware };
    }
    try {
      const proof = { scanEvidence: current.scanned, validateEvidence };
      const written = await writeHostedAdmission(store, silo, result, undefined, proof);
      if (written.status === AppendStatus.Appended) return { status: AppendStatus.Appended };
    } catch {
      // Read the original event once; a later delivery can read it again after a lost reply.
    }
    if (await savedResultMatches(store, silo, result)) {
      return { status: AppendStatus.Appended };
    }
    return { status: AppendStatus.Unavailable };
  } catch {
    return { status: AppendStatus.Unavailable };
  }
}

/** Run a queued image check unless cancellation arrived before the worker could claim it. */
export function runAndWriteHostedImageCheck(store, silo, serverId, attemptId, prepareImage,
  readSettings, readIndependentChecks, signal) {
  if (signal?.aborted) return Promise.resolve({ status: AppendStatus.Unavailable });
  return writeCurrentImageCheck(store, silo, serverId, attemptId,
    prepareImage, readSettings, readIndependentChecks, signal);
}
