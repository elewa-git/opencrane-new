/** @file Distinguish a previous publication from the policy changes under review. */

import { z } from 'zod';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

/** A superseded publication can be ignored only after receiving an object from the server. */
export const publicationRecordSchema = z.custom<object>(z.util.isObject);

/** Recognise publication of a policy that predates the current changes. */
export function isOlderPublication(policy: ToolPolicy | undefined): boolean {
  if (!policy?.driftHeld || !policy.publication) return false;
  return policy.publication.reviewRevision < policy.policyRevision;
}
