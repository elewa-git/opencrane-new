import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import type { z } from 'zod';
import type { GroupOptions, PersonalOAuthDependencies } from '@opencrane/tools-accounts/options';
import type { sessionSchema } from '@opencrane/tools-accounts-oauth-start';
import type { handoffSchema } from './personal-oauth-handoff.validator.ts';

export type PersonalOAuthHandoff = z.infer<typeof handoffSchema>;
export interface PersonalOAuthCallback {
  redirectUri: string;
  parameters: URLSearchParams;
}
export interface PersonalOAuthContext {
  options: GroupOptions;
  dependencies: PersonalOAuthDependencies;
  loadConfiguration: OAuthConfigurationLoader;
  handoff: PersonalOAuthHandoff;
}

/** Describe the membership lookup before the session validator requires a saved revision. */
export type RenewalSession = Omit<z.input<typeof sessionSchema>, 'memberRevision'> & {
  /** An absent member stream has no revision and must fail validation. */
  memberRevision: z.input<typeof sessionSchema>['memberRevision'] | undefined;
};
