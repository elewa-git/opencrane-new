/** @file Check the same image against its publisher, licence policy and vulnerability database. */
import { join } from 'node:path';

import { sha256Hex as hash } from '@opencrane/events/digest';
import { inspectHostedLicences } from '@opencrane/tools-catalogue/hosted-licences';
import { inspectHostedVulnerabilities } from '@opencrane/tools-catalogue/hosted-vulnerabilities';
import { blob } from '@opencrane/tools-images-contracts/settings';
import type { Attempt, Configuration } from '@opencrane/tools-images-contracts/settings/types';
import type { currentHostedVerification } from '@opencrane/tools-images-verification';
import { verifyHostedImage } from '@opencrane/tools-images-verification';

import { boundedFile, bundlePath } from './bundle.ts';
import { requireInput } from './operator.ts';

type PublisherEvidence = Parameters<typeof currentHostedVerification>[0];
type FailedCheck = { reasonCode: string };

/** Record when the evidence was checked and when it expires. */
function datedReceipt(evidence: PublisherEvidence | FailedCheck, engineVersion: string) {
  const checkedAt = new Date();
  const expiresAt = new Date(checkedAt.getTime() + 120_000);
  return { checkedAt: checkedAt.toISOString(),
    expiresAt: expiresAt.toISOString(), engineVersion,
    reportDigest: hash(JSON.stringify(evidence)) };
}

/** Associate a successful check with the tool and evidence behind it. */
function passedReceipt(evidence: PublisherEvidence, engineVersion: string) {
  const dated = datedReceipt(evidence, engineVersion);
  return { ...dated, verdict: 'pass' as const };
}

/** Retain the reason for a failed check without copying the full report. */
function failedReceipt(outcome: FailedCheck, engineVersion: string) {
  const dated = datedReceipt(outcome, engineVersion);
  return { ...dated, verdict: 'fail' as const, reasonCodes: [outcome.reasonCode] };
}

const notRun = { verdict: 'not_run' as const };

/** Run publisher, licence and vulnerability checks in order on the same image. */
async function independentChecks(config: Configuration, attempt: Attempt, repository: string) {
  const directory = bundlePath(config, attempt);
  /** Limit each request to the registered repository and local image files. */
  async function read(_repository: string, resource: string, _signal: AbortSignal) {
    requireInput(_repository === repository);
    if (resource === 'signature') {
      return boundedFile(join(directory, 'signature.json'), 64 * 1024);
    }
    requireInput(blob.test(resource));
    if (resource === `sha256:${attempt.imageDigest}`) {
      return boundedFile(join(directory, 'manifest.json'), 1024 * 1024);
    }
    return boundedFile(join(directory, 'blobs', resource.slice(7)), 32 * 1024 * 1024);
  }
  const request = { repository, imageDigest: attempt.imageDigest, platform: attempt.platform };
  const signature = await verifyHostedImage(request, config.trust, read, config.tools.cosign);
  if (signature.verdict !== 'pass') {
    if (signature.verdict !== 'fail') return;
    return { signature: failedReceipt(signature, 'cosign-2.6.1'),
      licence: notRun, vulnerability: notRun };
  }
  const licence = await inspectHostedLicences(request, config.trust, read, config.tools);
  if (licence.verdict !== 'pass') {
    if (licence.verdict !== 'fail') return;
    return { signature: passedReceipt(signature.evidence, 'cosign-2.6.1'),
      licence: failedReceipt(licence, 'syft-1.54.0'), vulnerability: notRun };
  }
  const vulnerability = await inspectHostedVulnerabilities(request, config.trust, read,
    config.tools);
  if (vulnerability.verdict === 'fail' && !('receipt' in vulnerability)) {
    // Keep failures from checks repeated before Grype with the check that refused them.
    if (vulnerability.reasonCode === 'signature_refused') {
      const failure = { ...vulnerability, reasonCode: 'signature_refused' };
      return { signature: failedReceipt(failure, 'cosign-2.6.1'),
        licence: notRun, vulnerability: notRun };
    }
    if (vulnerability.reasonCode === 'licence_refused') {
      const failure = { ...vulnerability, reasonCode: 'licence_refused' };
      return { signature: passedReceipt(signature.evidence, 'cosign-2.6.1'),
        licence: failedReceipt(failure, 'syft-1.54.0'), vulnerability: notRun };
    }
  }
  if (vulnerability.verdict !== 'pass' && vulnerability.verdict !== 'fail') return;
  if (!('receipt' in vulnerability) || !vulnerability.receipt) return;
  if (vulnerability.receipt['verdict'] !== vulnerability.verdict) return;
  return { signature: passedReceipt(signature.evidence, 'cosign-2.6.1'),
    licence: passedReceipt(licence.evidence, 'syft-1.54.0'),
    vulnerability: vulnerability.receipt };
}

export { independentChecks };
