/** @file Describe what Gateway can prepare for a personal tool call before checking access. */

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Db } from '@opencrane/projections/db';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type {
  OAuthConfigurationLoader, PersonalToolContext, PreparePersonalOAuth,
} from '@opencrane/tools-credentials-selection/types';

/** Limit the broker to the profile lock, the selected credential and its operator settings. */
export interface PersonalCredentialDispatch
{
  /** Renew a personal sign-in before confirming the selected account when supported. */
  preparePersonalOAuth?: PreparePersonalOAuth;
  /** Keep profile changes from replacing a credential while the broker sends it. */
  db: Pick<Db, 'lock'>;
  /** Read the credential for the approved profile generation from private custody. */
  custody: Pick<ReturnType<typeof connectionCustody>, 'readAccessMaterial'>;
  /** Check the sign-in settings against the selected account. */
  loadConfiguration: OAuthConfigurationLoader;
}

/** Check the selected account without giving Approver the profile lock or private credentials. */
export type PersonalPreparation = Pick<PersonalCredentialDispatch,
  'loadConfiguration' | 'preparePersonalOAuth'>;

/** Resolve only the operations installed for this permission request. */
export type ReadPersonalPreparation = () => PersonalPreparation | undefined;

/** Bind one verified choice to the authenticated requester before the short access check. */
export interface PersonalToolRequest
{
  /** Check this assistant against the member's recorded consent. */
  assistantId: string;
  /** Require the selected account to cover this exact tool. */
  toolName: string;
  /** Load the operator's public OAuth settings for the selected server. */
  loadConfiguration: OAuthConfigurationLoader;
  /** Keep the profile and selection revision that the turn authorised. */
  boundSelection: Pick<PersonalToolContext, 'profileId' | 'selectionRevision'>;
  /** Reuse the server events read before renewal when the caller has them. */
  serverRows?: StoredEvent[];
}

/** Check a personal account against the caller and tool on this turn. */
export interface PersonalCallRequest
{
  /** Refuse a personal call when Gateway has no account preparation service. */
  credentials: PersonalPreparation | undefined;
  /** Verify this assistant still has permission to use the selected account. */
  assistantId: string;
  /** Identify the requested registration from the authorisation route. */
  url: string | undefined;
  /** Check the tool named in these original request bytes. */
  body: string;
}
