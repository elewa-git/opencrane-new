/** @file Describe the worker's publisher request and the evidence that can be rechecked. */
import type { z } from 'zod';

import type { HostedImageVerdict } from '@opencrane/events-tools-images';

import type { requestSchema, trustSchema } from './schemas.ts';

/** Identify a validated image in a repository on one supported platform. */
export type Request = z.infer<typeof requestSchema>;

/** Receive the platform string for validation before reading any image files. */
export type PublisherRequest = Omit<Request, 'platform'> & {
  /** The verifier checks this platform against the allowed Linux architectures. */
  platform: string;
};

/** Supply the current key, repository, trust version and revocation decision. */
export type PublisherTrust = z.infer<typeof trustSchema>;

/** Match a previous verification to the exact image and the current operator settings. */
export type PublisherEvidence = {
  /** Select the signed manifest. */
  imageDigest: string;
  /** Identify the architecture selected from the image configuration. */
  platform: string;
  /** Identify the version of the publisher record at verification time. */
  trustVersion: number;
  /** Detect any change to the repository, key, version or revocation status. */
  trustDigest: string;
  /** Identify the public key that verified the detached signature. */
  signerDigest: string;
};

/** Return evidence only for a verified image and give a safe reason for other outcomes. */
export type Verification =
  | {
    /** A complete check accepted this signed image. */
    verdict: typeof HostedImageVerdict.Pass;
    /** Recheck this evidence if the operator changes the trusted publisher. */
    evidence: PublisherEvidence;
  }
  | {
    /** Separate definitive failure from an unavailable checking tool. */
    verdict: typeof HostedImageVerdict.Fail | typeof HostedImageVerdict.Unavailable;
    /** Give the worker the public reason without disclosing the registry or key. */
    reasonCode: string;
  };

/** Read one approved local image object and heed the verifier's cancellation signal. */
export type RegistryRead = (
  repository: string,
  resource: string,
  signal: AbortSignal,
) => Promise<Uint8Array>;
