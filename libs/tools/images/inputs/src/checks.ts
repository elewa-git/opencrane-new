/** @file Check the same image against its publisher, licence policy and vulnerability database. */
import { join } from 'node:path';

import { sha256HexOfJson } from '@opencrane/events-digest';
import { HostedImageVerdict } from '@opencrane/events-tools-images';
import { inspectHostedLicences } from '@opencrane/tools-images-licences';
import { inspectHostedVulnerabilities } from '@opencrane/tools-images-vulnerabilities';
import {
  blobPrefix, HostedImageRefusal, maximumSignatureBytes, signatureResource, syftVersion,
} from '@opencrane/tools-images-contracts/settings';
import type { RunImageTool } from '@opencrane/tools-images-contracts/scan';
import type { Attempt, Configuration } from '@opencrane/tools-images-contracts/settings/types';
import { verifyHostedImage } from '@opencrane/tools-images-verification';

import type { PublisherEvidence } from '@opencrane/tools-images-verification/types';

import { boundedFile, bundlePath, readBlob, readManifest } from './bundle.ts';
import { requireInput } from './operator.ts';

type FailedCheck = { reasonCode: string };

const receiptLifetimeMs = 120_000;
const publisherEngine = 'cosign-2.6.1';
const licenceEngine = `syft-${syftVersion}`;
const notRun = { verdict: HostedImageVerdict.NotRun } as const;

/** Record when the evidence was checked and when it expires. */
function datedReceipt(evidence: PublisherEvidence | FailedCheck, engineVersion: string)
{
  const checkedAt = new Date();
  const expiresAt = new Date(checkedAt.getTime() + receiptLifetimeMs);
  return {
    checkedAt: checkedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    engineVersion,
    reportDigest: sha256HexOfJson(evidence),
  };
}

/** Associate a successful check with the tool and evidence behind it. */
function passedReceipt(evidence: PublisherEvidence, engineVersion: string)
{
  const dated = datedReceipt(evidence, engineVersion);
  return { ...dated, verdict: HostedImageVerdict.Pass } as const;
}

/** Retain the reason for a failed check without copying the full report. */
function failedReceipt(outcome: FailedCheck, engineVersion: string)
{
  const dated = datedReceipt(outcome, engineVersion);
  const verdict = HostedImageVerdict.Fail;
  const reasonCodes = [outcome.reasonCode];
  return { ...dated, verdict, reasonCodes } as const;
}

/** Skip later checks if the publisher or the signed content failed verification. */
function publisherRefused(failure: FailedCheck)
{
  const signature = failedReceipt(failure, publisherEngine);
  return { signature, licence: notRun, vulnerability: notRun };
}

/** Include the signature evidence when the licence policy refuses an image. */
function licenceRefused(evidence: PublisherEvidence, failure: FailedCheck)
{
  const signature = passedReceipt(evidence, publisherEngine);
  const licence = failedReceipt(failure, licenceEngine);
  return { signature, licence, vulnerability: notRun };
}

/** Run publisher, licence and vulnerability checks in order on the same image. */
export async function independentChecks(
  config: Configuration, attempt: Attempt, repository: string, run: RunImageTool,
)
{
  const directory = bundlePath(config, attempt);
  /** Limit each request to the registered repository and local image files. */
  async function read(requestedRepository: string, resource: string, _signal: AbortSignal)
  {
    requireInput(requestedRepository === repository);
    if (resource === signatureResource)
    {
      const path = join(directory, 'signature.json');
      return boundedFile(path, maximumSignatureBytes);
    }
    if (resource === blobPrefix + attempt.imageDigest)
      return readManifest(directory);
    return readBlob(directory, resource);
  }

  const request = { repository, imageDigest: attempt.imageDigest, platform: attempt.platform };
  const tools = { ...config.tools, run };
  const signature = await verifyHostedImage(request, config.trust, read, tools.cosign, run);
  if (signature.verdict === HostedImageVerdict.Fail)
    return publisherRefused(signature);
  if (signature.verdict !== HostedImageVerdict.Pass)
    return;

  const licence = await inspectHostedLicences(request, config.trust, read, tools);
  if (licence.verdict === HostedImageVerdict.Fail)
    return licenceRefused(signature.evidence, licence);
  if (licence.verdict !== HostedImageVerdict.Pass)
    return;

  const vulnerability = await inspectHostedVulnerabilities(request, config.trust, read, tools);
  if (vulnerability.verdict === HostedImageVerdict.Fail && !('receipt' in vulnerability))
  {
    // The vulnerability scan repeats the earlier checks. Keep their original reason and digest.
    if (vulnerability.reasonCode === HostedImageRefusal.Signature)
    {
      const failure = { ...vulnerability, reasonCode: HostedImageRefusal.Signature };
      return publisherRefused(failure);
    }
    if (vulnerability.reasonCode === HostedImageRefusal.Licence)
    {
      const failure = { ...vulnerability, reasonCode: HostedImageRefusal.Licence };
      return licenceRefused(signature.evidence, failure);
    }
  }
  if (vulnerability.verdict !== HostedImageVerdict.Pass &&
    vulnerability.verdict !== HostedImageVerdict.Fail)
    return;
  if (!('receipt' in vulnerability) || !vulnerability.receipt)
    return;
  if (vulnerability.receipt['verdict'] !== vulnerability.verdict)
    return;
  return {
    signature: passedReceipt(signature.evidence, publisherEngine),
    licence: passedReceipt(licence.evidence, licenceEngine),
    vulnerability: vulnerability.receipt,
  };
}
