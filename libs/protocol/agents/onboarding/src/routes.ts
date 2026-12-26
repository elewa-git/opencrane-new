/** @file Share the HTTP addresses of onboarding reads and writes between Web and Server. */

const changes = '/api/personal/changes';
const revisions = '/api/onboarding/persona/revisions';

/** Register these paths on Server and select the same operation in a Web store. */
export const OnboardingRoute = {
  /** Check where the current member can go after sign-in. */
  Entry: '/api/onboarding/entry',
  /** Restore the current survey and approval. */
  Progress: '/api/onboarding',
  /** Save an answer, restart the survey or skip the remaining questions. */
  Survey: '/api/onboarding/survey',
  /** Generate, replace or approve a version of the personal assistant instructions. */
  Persona: '/api/onboarding/persona',
  /** List saved versions without returning their private text. */
  Revisions: revisions,
  /** Register a request for a specific version on Server. */
  Revision: `${revisions}/:revisionId`,
  /** Read, start or answer the member's welcome conversation. */
  Welcome: '/api/onboarding/welcome',
  /** Change whether the completed welcome is in the archive. */
  Archive: '/api/onboarding/welcome/archive',
  /** Register a request for the result of an earlier save on Server. */
  Receipt: `${changes}/:commandId`,
} as const;

/** Keep a personal change identifier in one path segment when looking up its original receipt. */
export function onboardingReceiptPath(commandId: string): string
{
  return `${changes}/${encodeURIComponent(commandId)}`;
}

/** Fetch only the private revision selected by the member. */
export function personaRevisionPath(revisionId: string): string
{
  return `${revisions}/${encodeURIComponent(revisionId)}`;
}
