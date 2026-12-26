/** @file Bind operator settings to the current saved attempt before a hosted scan can start. */
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { readHostedImageScanAttempt } from '@opencrane/tools-catalogue/hosted-image-reader';
import type { Inputs } from '@opencrane/tools-images-contracts/scan';
import { attemptSchema, blobPrefix, digest } from '@opencrane/tools-images-contracts/settings';
import type { Attempt } from '@opencrane/tools-images-contracts/settings/types';
import { prepareImage } from '@opencrane/tools-images-inputs/bundle';
import { independentChecks } from '@opencrane/tools-images-inputs/checks';
import {
  refusal, requireInput, configuration, scannerReady,
} from '@opencrane/tools-images-inputs/operator';

const streamPrefix = 'mcp-';
const digestSeparator = '@' + blobPrefix;
const text = z.string();

/** Match the saved installation and image digest to the registered repository. */
async function registeredRepository(store: EventStore, silo: string, serverId: string,
  imageDigest: string)
{
  const stream = streamPrefix + serverId;
  for await (const row of store.readStream(stream, 1, performance.now() + 10_000))
  {
    if (row.event.type !== ToolRegistrationEventType.Registered)
      continue;
    const data = eventFields(row.event);
    requireInput(row.event.silo === silo && row.event.subject === stream &&
      data['kind'] === ToolServerSource.Hosted && typeof data['locator'] === 'string');
    const suffix = digestSeparator + imageDigest;
    requireInput(data['locator'].endsWith(suffix));
    return data['locator'].slice(0, -suffix.length);
  }
  throw new Error(refusal);
}

/** Read a retry's explicit digest or the digest pinned in the original registration. */
function requestedDigest(trigger: EventEnvelope)
{
  const data = eventFields(trigger);
  if (trigger.type === HostedImageEventType.CheckRequested)
    return text.parse(data['imageDigest']);
  const locator = text.parse(data['locator']);
  const parts = locator.split(digestSeparator);
  return parts[1];
}

/** Read only operator-owned files. The saved event selects the exact digest and repository. */
async function readHostedImageInputs(store: EventStore, silo: string,
  trigger: EventEnvelope): Promise<Inputs>
{
  const path = process.env['HOSTED_IMAGE_CUSTODY_FILE'];
  requireInput(path);
  const custodyPath = path;
  const initial = await configuration(custodyPath, silo);
  await scannerReady(initial.parsed);
  const serverId = trigger.subject.slice(streamPrefix.length);
  const imageDigest = requestedDigest(trigger);
  requireInput(imageDigest && digest.test(imageDigest));
  const repository = await registeredRepository(store, silo, serverId, imageDigest);
  requireInput(repository === initial.parsed.trust.repository);

  /** Refuse a scan when a retry has replaced the saved attempt. */
  async function currentAttempt(raw: Attempt)
  {
    const attempt = attemptSchema.parse(raw);
    requireInput(attempt.imageDigest === imageDigest && attempt.serverId === serverId &&
      attempt.silo === silo);
    const saved = await readHostedImageScanAttempt(store, silo, serverId);
    requireInput(saved && attempt.silo === saved.silo &&
      attempt.serverId === saved.serverId && attempt.attemptId === saved.attemptId &&
      attempt.imageDigest === saved.imageDigest && attempt.platform === saved.platform);
    return attempt;
  }

  /** Reject settings that changed while the image was being checked. */
  async function unchanged()
  {
    const current = await configuration(custodyPath, silo);
    requireInput(current.digest === initial.digest);
    return current.parsed;
  }

  /** Confirm the attempt is still current before reading the image. */
  async function image(raw: Attempt)
  {
    try
    {
      const attempt = await currentAttempt(raw);
      return await prepareImage(initial.parsed, attempt);
    }
    catch
    {
      throw new Error(refusal);
    }
  }

  /** Read the scanner settings only if the operator file is unchanged. */
  async function settings()
  {
    const current = await unchanged();
    return { silo, ...current.scanner };
  }

  /** Recheck the attempt and settings before trusting independent evidence. */
  async function checks(raw: Attempt)
  {
    try
    {
      const attempt = await currentAttempt(raw);
      await unchanged();
      return await independentChecks(initial.parsed, attempt, repository);
    }
    catch
    {
      throw new Error(refusal);
    }
  }
  return { prepareImage: image, readSettings: settings, readIndependentChecks: checks };
}

/** Supply a worker with only the inputs authorised for this saved image. */
export async function trustedHostedImageInputs(store: EventStore, silo: string,
  trigger: EventEnvelope): Promise<Inputs>
{
  try
  {
    return await readHostedImageInputs(store, silo, trigger);
  }
  catch
  {
    // Hide private file names and configuration values from queue errors and logs.
    throw new Error(refusal);
  }
}
