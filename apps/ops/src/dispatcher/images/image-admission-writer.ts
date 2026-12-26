/** @file Save a checked image only with the original proof from this Ops worker. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { hostedImageCheckedSchema } from '@opencrane/events-tools-images';
import type {
  HostedImageProof, SubmittedResult,
} from '@opencrane/tools-catalogue/hosted-admission/types';
import {
  prepareHostedAdmission, savedImageCheckMatches,
} from '@opencrane/tools-catalogue/image-scan';

import { hasAuthenticatedImageEvidence } from './image-walk.ts';

/** Record an image decision only after matching the current attempt and evidence. */
export async function writeHostedAdmission(
  store: EventStore,
  silo: string,
  raw: SubmittedResult,
  now: Date | undefined,
  proof: HostedImageProof,
)
{
  const parsed = hostedImageCheckedSchema.safeParse(raw);
  const conflict = { status: AppendStatus.Conflict } as const;
  if (!proof)
    return conflict;
  const { scanEvidence, validateEvidence } = proof;
  if (!parsed.success || !hasAuthenticatedImageEvidence(scanEvidence) ||
      typeof validateEvidence !== 'function')
    return conflict;
  const result = parsed.data;
  const original = { scanEvidence, validateEvidence };
  const appendInput = await prepareHostedAdmission(store, silo, result, now, original);
  if ('status' in appendInput)
    return appendInput;
  if (!hasAuthenticatedImageEvidence(scanEvidence))
    return conflict;
  const appended = await store.append(appendInput);
  if (appended.status !== AppendStatus.Appended)
    return appended;
  // Check saved bytes because simultaneous retries can reach event-store deduplication.
  const saved = await store.readEvent(appended.sequence);
  if (!savedImageCheckMatches(saved.event, silo, result))
  {
    return conflict;
  }
  return { status: AppendStatus.Appended } as const;
}
