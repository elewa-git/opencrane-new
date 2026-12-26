/** @file Claim one image scan and check the saved attempt before Ops records a result. */
import { randomUUID } from 'node:crypto';

import type { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { sha256HexOfJson } from '@opencrane/events-digest';
import {
  HostedImageEventType,
  HostedImageVerdict,
  hostedImageScanClaimedSchema,
} from '@opencrane/events-tools-images';
import { ImageClaimStatus, MalwareVerdict } from '@opencrane/tools-images-contracts/settings';

import {
  day, imageScanClaimInput, matches, modelsResult, rowsFor, same, validDates,
} from './hosted-admission.ts';
import type {
  HostedImageProof, Result, SubmittedImage, ValidatedMalwareEvidence,
} from './hosted-admission.types.ts';
import { foldHostedAdmission } from './hosted-image-reader.ts';

type ImageScanClaim = z.infer<typeof hostedImageScanClaimedSchema>;

/** Check the saved claim and the identity that made it. */
function scanClaimMatches(event: EventEnvelope, silo: string, claim: ImageScanClaim)
{
  if (event.type !== HostedImageEventType.ScanClaimed || event.silo !== silo ||
      event.subject !== `mcp-${claim.serverId}` || event.source !== EventSource.Models ||
      event.principal?.kind !== PrincipalKind.System || event.principal.id !== EventSource.Models)
    return false;
  const parsed = hostedImageScanClaimedSchema.safeParse(event.data);
  return parsed.success && same(parsed.data, claim);
}

/** Avoid starting another scan of the same attempt. */
function claimAlreadySaved(event: EventEnvelope, silo: string, claim: ImageScanClaim)
{
  if (event.type !== HostedImageEventType.ScanClaimed || event.silo !== silo ||
      event.subject !== `mcp-${claim.serverId}`)
    return false;
  const parsed = hostedImageScanClaimedSchema.safeParse(event.data);
  return parsed.success && parsed.data.attemptId === claim.attemptId;
}

/** Require a confirmed claim before a worker starts the scan. */
export async function claimHostedImageScan(store: EventStore, silo: string,
  rawClaim: SubmittedImage)
{
  const parsed = imageScanClaimInput.safeParse(rawClaim);
  if (!parsed.success)
    return { status: ImageClaimStatus.Unavailable } as const;
  // Give each caller its own identity even when it races with the same attempt.
  const claim = { ...parsed.data, claimantId: randomUUID() };
  const rows = await rowsFor(store, claim.serverId);
  const state = foldHostedAdmission(rows, silo, claim.serverId);
  if (!state || !matches(state, claim))
    return { status: ImageClaimStatus.Unavailable } as const;
  if (state.checks)
    return { status: ImageClaimStatus.Completed } as const;
  for (const row of rows)
  {
    if (claimAlreadySaved(row.event, silo, claim))
    {
      return { status: ImageClaimStatus.Unavailable } as const;
    }
  }

  const subject = `mcp-${claim.serverId}`;
  const fields = [silo, subject, HostedImageEventType.ScanClaimed, claim.attemptId];
  const eventId = sha256HexOfJson(fields);
  const event = envelope(silo, subject, HostedImageEventType.ScanClaimed, claim, eventId);
  try
  {
    const input = { event, expectedSequence: rows.at(-1)!.sequence };
    const appended = await store.append(input);
    if (appended.status !== AppendStatus.Appended || appended.outcome?.kind !== AppendStatus.Appended)
    {
      return { status: ImageClaimStatus.Unavailable } as const;
    }
    const saved = await store.readEvent(appended.sequence);
    if (!scanClaimMatches(saved.event, silo, claim))
      return { status: ImageClaimStatus.Unavailable } as const;
    return { status: ImageClaimStatus.Claimed } as const;
  }
  catch
  {
    // Treat a lost claim reply as claimed by another worker until history proves otherwise.
    return { status: ImageClaimStatus.Unavailable } as const;
  }
}

/** Keep scanner evidence private and tied to the exact attempt and malware result. */
function matchesScanEvidence(scanEvidence: HostedImageProof['scanEvidence'], result: Result, silo: string)
{
  if (!scanEvidence)
    return false;
  return scanEvidence.silo === silo && scanEvidence.serverId === result.serverId &&
    scanEvidence.attemptId === result.attemptId &&
    scanEvidence.imageDigest === result.imageDigest &&
    scanEvidence.platform === result.platform &&
    same(scanEvidence.malware, result.checks.malware);
}

/** Confirm the original clean result and its expiry after reading history. */
async function currentMalwareEvidence(result: Result, silo: string, scanEvidence: HostedImageProof['scanEvidence'],
  validateEvidence: HostedImageProof['validateEvidence'])
{
  // Check the private scan after reading history, immediately before this append.
  if (!matchesScanEvidence(scanEvidence, result, silo))
    return;
  let evidence: ValidatedMalwareEvidence;
  try
  {
    evidence = await validateEvidence();
    if (!evidence || evidence.verdict !== MalwareVerdict.Clean || !evidence.malware ||
        !same(evidence.malware, result.checks.malware))
      return;
  }
  catch
  {
    // Refuse a failed proof check before append; no event-store reply is uncertain.
    return;
  }
  const now = new Date();
  const malware = result.checks.malware;
  if (!validDates(result, now.getTime()) || malware.verdict !== HostedImageVerdict.Pass)
    return;
  if (now.getTime() >= Date.parse(malware.expiresAt) ||
      now.getTime() >= Date.parse(malware.databaseUpdatedAt) + day)
    return;
  return now;
}

/** Read the current attempt and revalidate the receipt before preparing a conditional write. */
export async function prepareHostedAdmission(
  store: EventStore,
  silo: string,
  result: Result,
  now: Date | undefined,
  proof: HostedImageProof,
)
{
  const conflict = { status: AppendStatus.Conflict } as const;
  const { scanEvidence, validateEvidence } = proof;
  const rows = await rowsFor(store, result.serverId);
  now ??= new Date();
  const state = foldHostedAdmission(rows, silo, result.serverId, now);
  if (!state || !matches(state, result))
    return conflict;
  if (state.checks)
  {
    if (same(state.checks, result.checks))
      return { status: AppendStatus.Appended } as const;
    return conflict;
  }
  if (!validDates(result, now.getTime()))
    return conflict;
  const checkedNow = await currentMalwareEvidence(result, silo, scanEvidence, validateEvidence);
  if (!checkedNow)
    return conflict;
  const subject = `mcp-${result.serverId}`;
  const fields = [silo, subject, HostedImageEventType.Checked, result.attemptId];
  const eventId = sha256HexOfJson(fields);
  const event = envelope(silo, subject, HostedImageEventType.Checked, result, eventId, now);
  return { event, expectedSequence: rows.at(-1)!.sequence };
}

/** Match the confirmed event to both the supplied receipt and the permitted worker identity. */
export function savedImageCheckMatches(event: EventEnvelope, silo: string, result: Result)
{
  return same(event.data, result) && modelsResult(event, silo, result.serverId);
}
