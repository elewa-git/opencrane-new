import type { OAuthConfigurationLoader } from '@opencrane/models/oauth-selection';
import type { PersonalKeyDependencies } from './personal/personal-key-save.ts';
import type { RemoteNetwork } from '@opencrane/isolation';
import type { connectionCustody } from '@opencrane/secrets';
import type { Db } from '@opencrane/projections';
import type { GroupOptions as MembershipOptions } from '@opencrane/people';

export interface PersonalOAuthDependencies {
  custody: ReturnType<typeof connectionCustody>;
  db: Pick<Db, 'lock'>;
  network?: RemoteNetwork;
}
export interface GroupOptions extends MembershipOptions {
  personalOAuth?: PersonalOAuthDependencies;
  personalKeys?: PersonalKeyDependencies;
  loadOAuthConfiguration?: OAuthConfigurationLoader;
}
