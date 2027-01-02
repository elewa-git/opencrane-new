/** @file Describe a single credential delivery and the services the broker needs to complete it. */

import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import type { RemoteSendDeadline } from '@opencrane/isolation-network-https/types';
import type { PersonalCredentialDispatch }
  from '@opencrane/tools-credentials-personal-preparation/types';
import type {
  CredentialAccess, PrepareCredentialAccess, PreparedCredentialRelease,
} from '@opencrane/tools-credentials-release/types';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';

/** Supply the checked identity and callbacks for a single delivery. */
export interface CredentialSendRequest
{
  /** Identify the installation that owns the saved decision. */
  silo: string;
  /** Match the decision recorded for this tool call. */
  decisionId: string;
  /** Identify the personal account and permit that were approved. */
  release: PersonalCredentialRelease;
  /** Read the operator settings used to verify a renewed sign-in. */
  loadConfiguration: OAuthConfigurationLoader;
  /** Supply live access checks with their original deadline. */
  prepareAccess: PrepareCredentialAccess;
  /** Withhold the credential unless TLS verifies the peer before both deadlines. */
  sendAccess: (material: string, limit: RemoteSendDeadline) => Promise<void>;
  /** Reuse evidence prepared for this exact request before queuing. */
  prepared?: PreparedCredentialRelease | undefined;
}

/** Bind a single credential delivery to the approved request and its remaining lifetime. */
export interface PersonalCredentialRequest
{
  /** Identify the permission recorded for this exact tool call. */
  decisionId: string;
  /** Match the saved account and tool to the member's approved release. */
  release: PersonalCredentialRelease;
  /** Refuse dispatch after this time on the monotonic clock in milliseconds. */
  deadline: number;
  /** Confirm that the caller still has permission to use the selected tool. */
  confirmAccess: CredentialAccess['checkAccess'];
  /** Pass the credential to the approved transport without retaining it. */
  sendAccess: CredentialSendRequest['sendAccess'];
}

/** Provide only the lock, private account reader and settings needed during delivery. */
export type CredentialBrokerServices = Pick<PersonalCredentialDispatch,
  'db' | 'custody' | 'loadConfiguration'>;

/** Bind the permission check and one-use sender to the same decision. */
export type CredentialDelivery = Pick<CredentialSendRequest,
  'decisionId' | 'prepareAccess' | 'sendAccess'>;
