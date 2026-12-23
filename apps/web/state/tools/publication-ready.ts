import type { ToolPolicy } from '@opencrane/protocol';

/** Exclude missing values and lists before reading a reply field. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Recognise publication of a policy that predates the current changes. */
export function isOlderPublication(policy: ToolPolicy | undefined): boolean {
  if (!policy?.driftHeld || !policy.publication) return false;
  return policy.publication.reviewRevision < policy.policyRevision;
}

/** Accept a usable position only when the server confirms the append. */
export function savedSequence(value: unknown): number | null {
  if (!isRecord(value) || value['status'] !== 'appended') return null;
  const sequence = value['sequence'];
  return typeof sequence === 'number' && Number.isSafeInteger(sequence) && sequence > 0
    ? sequence : null;
}
