import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/oauth';
import type { z } from 'zod';
import type { GroupOptions, PersonalOAuthDependencies } from '../options.types.ts';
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
