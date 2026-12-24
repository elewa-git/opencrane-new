/** @file Bind operator settings to the current saved attempt before a hosted scan can start. */
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readHostedImageScanAttempt } from '@opencrane/tools-catalogue/hosted-image-reader';
import type { Inputs } from '@opencrane/tools-images-contracts/scan';
import { digest, attemptSchema } from '@opencrane/tools-images-contracts/settings';
import type { Attempt } from '@opencrane/tools-images-contracts/settings/types';
import { prepareImage } from '@opencrane/tools-images-inputs/bundle';
import { independentChecks } from '@opencrane/tools-images-inputs/checks';
import {
  refusal, requireInput, configuration, scannerReady,
} from '@opencrane/tools-images-inputs/operator';

/** Match the saved installation and image digest to the registered repository. */
async function registeredRepository(store: EventStore, silo: string, serverId: string,
  imageDigest: string) {
  const stream = `mcp-${serverId}`;
  for await (const row of store.readStream(stream, 1, performance.now() + 10_000)) {
    if (row.event.type !== 'mcp.server_registered') continue;
    const data = z.record(z.string(), z.unknown()).parse(row.event.data);
    requireInput(row.event.silo === silo && row.event.subject === stream &&
      data['kind'] === 'hosted' && typeof data['locator'] === 'string');
    const suffix = `@sha256:${imageDigest}`;
    requireInput(data['locator'].endsWith(suffix));
    return data['locator'].slice(0, -suffix.length);
  }
  throw new Error(refusal);
}

/** Read only operator-owned files. The saved event selects the exact digest and repository. */
async function readHostedImageInputs(store: EventStore, silo: string,
  trigger: EventEnvelope): Promise<Inputs> {
  const path = process.env['HOSTED_IMAGE_CUSTODY_FILE'];
  requireInput(path);
  const custodyPath = path;
  const initial = await configuration(custodyPath, silo);
  await scannerReady(initial.parsed);
  const serverId = trigger.subject.slice(4);
  const data = z.record(z.string(), z.unknown()).parse(trigger.data);
  let imageDigest: string | undefined;
  if (trigger.type === 'mcp.image_check_requested') {
    imageDigest = z.string().parse(data['imageDigest']);
  } else {
    const locator = z.string().parse(data['locator']);
    imageDigest = locator.split('@sha256:')[1];
  }
  requireInput(imageDigest && digest.test(imageDigest));
  const repository = await registeredRepository(store, silo, serverId, imageDigest);
  requireInput(repository === initial.parsed.trust.repository);
  /** Refuse a scan when a retry has replaced the saved attempt. */
  async function requireCurrentAttempt(attempt: Attempt) {
    const saved = await readHostedImageScanAttempt(store, silo, serverId);
    requireInput(saved && attempt.silo === saved.silo &&
      attempt.serverId === saved.serverId && attempt.attemptId === saved.attemptId &&
      attempt.imageDigest === saved.imageDigest && attempt.platform === saved.platform);
  }
  /** Reject settings that changed while the image was being checked. */
  async function unchanged() {
    const current = await configuration(custodyPath, silo);
    requireInput(current.digest === initial.digest);
    return current.parsed;
  }
  /** Confirm the attempt is still current before reading the image. */
  async function image(raw: Attempt) {
    try {
      const attempt = attemptSchema.parse(raw);
      requireInput(attempt.imageDigest === imageDigest && attempt.serverId === serverId &&
        attempt.silo === silo);
      await requireCurrentAttempt(attempt);
      return await prepareImage(initial.parsed, attempt);
    } catch {
      throw new Error(refusal);
    }
  }
  /** Read the scanner settings only if the operator file is unchanged. */
  async function settings() {
    const current = await unchanged();
    return { silo, ...current.scanner };
  }
  /** Recheck the attempt and settings before trusting independent evidence. */
  async function checks(raw: Attempt) {
    try {
      const attempt = attemptSchema.parse(raw);
      requireInput(attempt.imageDigest === imageDigest && attempt.serverId === serverId &&
        attempt.silo === silo);
      await requireCurrentAttempt(attempt);
      await unchanged();
      return await independentChecks(initial.parsed, attempt, repository);
    } catch {
      throw new Error(refusal);
    }
  }
  return { prepareImage: image, readSettings: settings, readIndependentChecks: checks };
}

/** Supply a worker with only the inputs authorised for this saved image. */
export async function trustedHostedImageInputs(store: EventStore, silo: string,
  trigger: EventEnvelope): Promise<Inputs> {
  try {
    return await readHostedImageInputs(store, silo, trigger);
  } catch {
    // Hide private file names and configuration values from queue errors and logs.
    throw new Error(refusal);
  }
}
