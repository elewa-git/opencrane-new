/**
 * @file Describe what a personal sign-in needs from the moment it starts until it is confirmed.
 */
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import type { z } from 'zod';
import type { GroupOptions, PersonalOAuthDependencies } from '@opencrane/tools-accounts/options';
import type { sessionSchema } from '@opencrane/tools-accounts-oauth-start/request';
import type { handoffSchema } from './personal-oauth-handoff.validator.ts';

/** Carry the member's session and chosen account through the visit to the provider. */
export type PersonalOAuthHandoff = z.infer<typeof handoffSchema>;
/** Hold what the browser brought back from the provider. */
export interface PersonalOAuthCallback {
  /** Address the browser returned to. It must match the saved settings. */
  redirectUri: string;
  /** Unchecked values from the address, including the code and state. */
  parameters: URLSearchParams;
}
/** Gather the services and saved details used to finish or cancel one sign-in. */
export interface PersonalOAuthContext {
  /** Reach the event store and the member's access checks. */
  options: GroupOptions;
  /** Reach private credential storage and the provider. */
  dependencies: PersonalOAuthDependencies;
  /** Read the current sign-in settings, so a change can stop the attempt. */
  loadConfiguration: OAuthConfigurationLoader;
  /** Identify the attempt that this member started. */
  handoff: PersonalOAuthHandoff;
}

/** Describe the membership lookup before the session validator requires a saved revision. */
export type RenewalSession = Omit<z.input<typeof sessionSchema>, 'memberRevision'> & {
  /** An absent member stream has no revision and must fail validation. */
  memberRevision: z.input<typeof sessionSchema>['memberRevision'] | undefined;
};
