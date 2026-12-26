/** @file Describe the services and account references used to set up tool access. */
import type { TurnToolServerState } from '@opencrane/tools-offers/types';
import type { OAuthConfigurationLoader } from '@opencrane/models/oauth-selection';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { Db } from '@opencrane/projections/db';
import type { GroupOptions as MembershipOptions } from '@opencrane/people/group-options';

import type { PersonalKeyDependencies } from '@opencrane/tools-credentials-personal/save.types';

/** Keep private credentials and the profile lock with the sign-in operation. */
export interface PersonalOAuthDependencies {
  /** Store the credential separately from its reference in the event log. */
  custody: ReturnType<typeof connectionCustody>;
  /** Hold the profile lock while changing the saved credential. */
  db: Pick<Db, 'lock'>;
  /** Supply the network client for a provider request. */
  network?: RemoteNetwork;
}

/** Add optional account services to the signed-in member’s access checks. */
export interface GroupOptions extends MembershipOptions {
  /** Renew or connect a personal account when sign-in is configured. */
  personalOAuth?: PersonalOAuthDependencies;
  /** Save a personal key only when secure storage is available. */
  personalKeys?: PersonalKeyDependencies;
  /** Read the service’s current sign-in settings before offering a connection. */
  loadOAuthConfiguration?: OAuthConfigurationLoader;
}

/** Identify an eligible tool server before suggesting a sign-in method. */
export type Candidate = Pick<TurnToolServerState, 'serverId' | 'connectionId' | 'serverInfo'>;

/** Match the configured service with the requested tool connection. */
export type Target = {
  /** Tool server the member wants to use. */
  serverId: string;
  /** Installed connection that must still belong to the server. */
  connectionId: string;
};
