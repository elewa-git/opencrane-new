/** @file Describe a sign-in attempt whose private values are safely stored. */
import type { CustodyStage } from '@opencrane/secrets-stages/types';

/**
 * Give the caller references to the private values, or `unknown` without a reason.
 * A failure stays unexplained because its cause could contain private values.
 */
export type Preparation<Stage extends CustodyStage> = {
  /** Preparation failed or was refused. */
  status: 'unknown';
} | {
  /** The private values are stored and the attempt can be recorded. */
  status: 'prepared';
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
