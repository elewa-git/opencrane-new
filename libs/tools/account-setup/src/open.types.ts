/** @file Describe the limited account operations passed to the public Server at startup. */

import type { personalOAuthRefresh } from '@opencrane/tools-accounts-personal/refresh';
import type {
  PersonalOAuthDependencies, PersonalOAuthRefreshOptions,
} from '@opencrane/tools-accounts/options';

/** Supply the same profile lock, event operations and provider settings for a renewal. */
export type RenewalSettings = Omit<PersonalOAuthRefreshOptions, 'custody'>;

/** Keep active credentials private while the member connects an account or renews a sign-in. */
export interface AccountSetup
{
  /** Stage a submitted key after the Gateway check succeeds. */
  key: Pick<PersonalOAuthDependencies['custody'], 'stage'>;
  /** Save and finish a private sign-in attempt without reading the active credential. */
  consent: PersonalOAuthDependencies['custody'];
  /** Prepare a renewal worker with the private store already selected. */
  renewal: (settings: RenewalSettings) => ReturnType<typeof personalOAuthRefresh>;
}
