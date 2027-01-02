/** @file Describe a sign-in attempt whose private values are safely stored. */
import type { CustodyStage } from '@opencrane/secrets-stages/types';

/** Name how the preparation of a sign-in attempt can end. */
export const PreparationStatus = {
  /** It failed or was refused. The cause stays private. */
  Unknown: 'unknown',
  /** The private values are stored safely. */
  Prepared: 'prepared',
} as const;

/**
 * Give the caller references to the private values, or `unknown` without a reason.
 * A failure stays unexplained because its cause could contain private values.
 */
export type Preparation<Stage extends CustodyStage> = {
  /** Preparation failed or was refused. */
  status: typeof PreparationStatus.Unknown;
} | {
  /** The private values are stored and the attempt can be recorded. */
  status: typeof PreparationStatus.Prepared;
  /** Account, owner and time limit that the stored values belong to. */
  stage: Stage;
  /** Find the exact stored copy. */
  identity: {
    /** Name of the stored copy. */
    reference: string;
    /** Refuse another copy that was later created under the same name. */
    uid: string;
    /** Refuse the copy if its contents were replaced. */
    resourceVersion: string;
  };
  /** Recognise the provider's reply without keeping the secret state. */
  stateDigest: string;
  /** Public half of the proof sent to the provider. */
  challenge: string;
  /** Permissions to ask for, limited to those the reviewed tools need. */
  requestedScopes: string[];
};
