/** @file Describe the local Computer image, isolation settings and credential under test. */

import type { JsonWebKey } from 'node:crypto';
import type { IssuedToken } from '@opencrane/auth/tokens';

/** Choose the test image and the conditions that should apply on every restart. */
export type UploadComputerOptions = {
  /** Use this image instead of the one selected by COMPUTER_TEST_IMAGE. */
  image?: string;
  /** Run with the read-only filesystem and resource limits used by isolation checks. */
  protected?: boolean;
  /** Hold the model stub's tool response while a private request is in progress. */
  holdPrivateTool?: boolean;
  /** Keep the source installed in the image instead of mounting the current checkout. */
  installedSource?: boolean;
  /** Add the environment settings required by this test to the container. */
  environment?: Record<string, string>;
};

/** Submit the issued token with a candidate verifier, including legacy tokens without one. */
export type InstallationCredential = IssuedToken & {
  /** The Computer validates this key before accepting the new token. */
  verifier?: JsonWebKey | undefined;
};
