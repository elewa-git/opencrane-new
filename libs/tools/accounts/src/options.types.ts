/** @file Describe the services and account references used to set up tool access. */
import type { AuthConfig } from '@opencrane/auth/config';
import type { readCatalogueState } from '@opencrane/models/catalogue-authority';
import type { TurnToolServerState } from '@opencrane/tools-offers/types';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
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

/** Use the current membership and provider settings when renewing a selected account. */
export interface PersonalOAuthRefreshOptions extends PersonalOAuthDependencies
{
  /** Read the selected account and current membership before renewing. */
  store: MembershipOptions['store'];
  /** Recheck permission for the selected tool server in the member’s installation. */
  binding: MembershipOptions['binding'];
  /** Load the provider settings that applied to the saved permission. */
  loadConfiguration: OAuthConfigurationLoader;
}

/** Identify installed sign-in methods without exposing a store or an identity check. */
export interface ConnectionServices
{
  /** Check that the profile lock required to store a key is available. */
  personalKeys?: Pick<PersonalKeyDependencies, 'db'>;
  /** Check that the profile lock required for sign-in is available. */
  personalOAuth?: Pick<PersonalOAuthDependencies, 'db'>;
  /** Read the service’s current sign-in settings before offering a connection. */
  loadOAuthConfiguration?: OAuthConfigurationLoader;
}

/** Check membership and report account availability without reading or staging credentials. */
export type GroupOptions = MembershipOptions & ConnectionServices;

/** Allow the key form to verify and stage a submission after checking access. */
export interface PersonalKeyOptions extends GroupOptions
{
  /** Verify the submitted key and stage it without reading any saved key. */
  personalKeys?: PersonalKeyDependencies;
}

/** Allow only the sign-in routes to exchange a provider response for a credential. */
export interface PersonalOAuthOptions extends GroupOptions
{
  /** Complete sign-in when the installation supports OAuth. */
  personalOAuth?: PersonalOAuthDependencies;
}

/** Supply both sign-in methods when Server registers the personal account routes. */
export type AccountRouteOptions = PersonalKeyOptions & PersonalOAuthOptions;

/** Identify an eligible tool server before suggesting a sign-in method. */
export type Candidate = Pick<TurnToolServerState, 'serverId' | 'connectionId' | 'serverInfo'>;

/** Match the configured service with the requested tool connection. */
export type Target = {
  /** Tool server the member wants to use. */
  serverId: string;
  /** Installed connection that must still belong to the server. */
  connectionId: string;
};

/** Describe the saved registration checked against the provider setup. */
export type ConnectionCatalogue = Awaited<ReturnType<typeof readCatalogueState>>;

/** Resolve the approved sign-in method against one installation's current catalogue. */
export type ConnectionSetup = ConnectionServices & {
  /** Supply the expected redirect address for this installation. */
  config: AuthConfig;
  /** Read the registration to check whether its OAuth settings still match. */
  readCatalogue: (serverId: string) => Promise<ConnectionCatalogue>;
};
