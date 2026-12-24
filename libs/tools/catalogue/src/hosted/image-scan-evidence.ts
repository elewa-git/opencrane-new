/** @file Verify that the private image walk issued the submitted evidence. */
import type { AuthenticatedImageEvidence } from '@opencrane/tools-images-contracts/scan';
import { hasAuthenticatedImageEvidence as issuedByImageWalk }
  from '@opencrane/tools-images-malware/walk';

/** Accept evidence only from the scanner that examined the image in this process. */
export function hasAuthenticatedImageEvidence(value: AuthenticatedImageEvidence | undefined):
  value is AuthenticatedImageEvidence {
  return issuedByImageWalk(value);
}
