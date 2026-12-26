/** @file Describe the saved worker result and the current decision shown to an administrator. */
import type { z } from 'zod';

import type { hostedImageCheckedSchema } from '@opencrane/events-tools-images';
import type { hostedAdmissionSchema } from '@opencrane/protocol/integrations';
import type { AuthenticatedImageEvidence } from '@opencrane/tools-images-contracts/scan';
import type { MalwareVerdict } from '@opencrane/tools-images-contracts/settings';

/** Describe a checked result before deciding whether it still applies. */
type Result = z.infer<typeof hostedImageCheckedSchema>;
/** Describe the current outcome for the registered tool. */
type Admission = z.infer<typeof hostedAdmissionSchema>;

type MalwareEvidence = Result['checks']['malware'];

/** Retain the verdict and malware receipt that the private worker rechecks before writing. */
export type ValidatedMalwareEvidence = {
  /** Only a clean scan can confirm this result. */
  verdict: typeof MalwareVerdict.Clean;
  /** Match this receipt to the one carried by the saved image result. */
  malware: MalwareEvidence;
};

/** Pair the original scanner object with the worker that can revalidate it. */
export type HostedImageProof = {
  /** Require the exact object issued by the scanner. A missing proof always fails. */
  scanEvidence: AuthenticatedImageEvidence | undefined;
  /** Recheck the original scan after reading history, immediately before appending. */
  validateEvidence: () => Promise<ValidatedMalwareEvidence>;
};

type ImageIdentity = Omit<Result, 'checks'>;

/** Receive the requested image identity before validating its platform. */
export type SubmittedImage = Omit<ImageIdentity, 'platform'> & {
  /** The claim and receipt schemas check the supported Linux architecture. */
  platform: string;
};

/** Receive the worker's four outcomes before checking their individual receipt fields. */
export type SubmittedResult = SubmittedImage & {
  /** The event schema validates each verdict and its required evidence together. */
  checks: Record<keyof Result['checks'], {
    /** The worker reports the verdict before the writer validates its receipt. */
    verdict: string;
  }>;
};

export type { Result, Admission };
