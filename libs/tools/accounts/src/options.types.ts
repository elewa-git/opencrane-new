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

type Store = ReturnType<typeof connectionCustody>;

/** Reconcile one private copy against its saved account without reading the credential. */
export type ConnectionCleanupStore = Pick<Store, 'recover' | 'remove' | 'retire'>;

/** Allow the scheduled scan to find private copies before applying the same cleanup rules. */
export type ConnectionScanStore = ConnectionCleanupStore & Pick<Store, 'candidates'>;

/** Report only counts for a completed page, without exposing credential identities. */
export interface ConnectionScanCounts
{
  /** Count every candidate, including copies owned by other silos. */
  examined: number;
  /** Count only removals that the credential store confirmed. */
  deleted: number;
}

/** Run one serial maintenance loop for the dispatcher that owns this installation. */
export interface ConnectionScanOptions
{
  /** Check only copies belonging to this silo. */
  silo: string;
  /** Stop before another page and let the current page finish. */
  signal: AbortSignal;
  /** Accept a shorter interval in tests. An omitted value uses the production interval. */
  intervalMs?: number | undefined;
  /** Report completed pages through the dispatcher's existing logger. */
  logger: {
    /** Record counts and a fixed message without printing the page continuation. */
    info(counts: ConnectionScanCounts, message: string): void;
  };
}

/** Bind the sign-in attempt to the member’s profile lock. */
export interface PersonalOAuthDependencies
{
  /** Prepare and confirm a private attempt without reading an active credential. */
  custody: Pick<Store, 'prepareAttempt' | 'readAttempt' | 'recover' | 'claimSend' | 'stage'>;
  /** Hold the profile lock while changing the saved credential. */
  db: Pick<Db, 'lock'>;
  /** Supply the network client for a provider request. */
  network?: RemoteNetwork;
}

/** Check saved access and append a conditional renewal under the existing store clock. */
export type RenewalEvents = Pick<MembershipOptions['store'], 'readStream' | 'head' | 'clock' | 'append'>;

/** Use the current membership and provider settings when renewing a selected account. */
export interface PersonalOAuthRefreshOptions
  extends Pick<PersonalOAuthDependencies, 'db' | 'network'>
{
  /** Retain the old token until expiry before retiring a renewed account’s previous generation. */
  custody: Pick<Store, 'readAttempt' | 'recover' | 'claimSend' | 'stage' | 'retire'
    | 'hasRefreshMaterial' | 'readRefreshMaterial' | 'readRevocationMaterial'>;
  /** Read the selection and membership, then record and confirm the renewal. */
  store: RenewalEvents;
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
