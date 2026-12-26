/** @file Describe the account evidence and renewal callbacks shared by turn and profile checks. */
import type { z } from 'zod';

import type {
  connectionSelectedDataSchema,
  ProfileAction,
} from '@opencrane/events-connections/profiles';
import type { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';

/** Identify the exact profile chosen by a member, excluding an event that cleared the choice. */
export type SelectedProfile = Extract<
  z.infer<typeof connectionSelectedDataSchema>,
  {
    /** Use only the event that names a chosen profile revision. */
    action: typeof ProfileAction.Select;
  }
>;

/** Bind the requester and account to the checked profile and policy before a personal tool call. */
export interface PersonalToolContext
{
  /** Identify the member on whose behalf the assistant acts. */
  requesterId: string;
  /** Identify the registered tool server selected for this call. */
  serverId: string;
  /** Require the reviewed installation associated with this account. */
  connectionId: string;
  /** Name the member's chosen profile on the installation. */
  profileId: string;
  /** Identify the saved profile revision checked for this request. */
  profileRevision: number;
  /** Refuse a later change to the member's choice of account. */
  selectionRevision: number;
  /** Identify the credential version associated with the verified account. */
  generation: number;
  /** Require the tool policy checked when preparing the call. */
  policyRevision: number;
  /** Match the account without including the underlying identity. */
  accountDigest: string;
  /** Match the approved access scopes without exposing the credential. */
  scopeDigest: string;
  /** Describe the account to the member when asking for confirmation. */
  accountLabel: string;
  /** Require a fresh check after this time in milliseconds since the Unix epoch. */
  expiresAt: number;
}

/** Read the operator's candidate settings. Check every required field before using them. */
export type OAuthConfigurationLoader = (
  serverId: string,
) => Promise<Partial<z.input<typeof oauthConfigurationSchema>> | undefined>;

/** Renew the selected profile when due. The caller still checks tool access. */
export type PreparePersonalOAuth = (userId: string, serverId: string) => Promise<void>;
