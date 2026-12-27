/** @file Describe the live checks and saved evidence needed to release a tool credential. */

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type {
  CredentialRelease, PersonalCredentialRelease,
} from '@opencrane/events-tools-credentials/types';
import type { RemoteSendDeadline } from '@opencrane/isolation-network-https/types';
import type { Db } from '@opencrane/projections/db';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { foldConnection } from '@opencrane/tools-credentials-history/personal';
import type { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';
import type {
  OAuthConfigurationLoader, PersonalToolContext, PreparePersonalOAuth,
} from '@opencrane/tools-credentials-selection/types';

import type { SelectionDependencies } from '@opencrane/tools-credentials-choice/types';
import type { routineCompanyReleaseFacts } from './routine-company-release.ts';

/** Keep one permission check and its original deadline through the audit and the send. */
export interface CredentialAccess
{
  /** Stop when the store's monotonic clock reaches this time in milliseconds. */
  deadline: number;
  /** Reject a change in permission before the caller uses the credential. */
  checkAccess: () => Promise<void>;
}

/** Start the live check only after the caller has gathered the saved evidence. */
export type PrepareCredentialAccess = () => Promise<CredentialAccess>;

/** Preserve the positions observed while matching the decision to the account. */
interface ReleaseEvidence
{
  /** Match the approved tool call and the identity that requested it. */
  decision: EventEnvelope;
  /** Refuse a changed grant, account or policy before release. */
  positions: Map<string, number>;
  /** Prevent a second send when a previous attempt already recorded its release. */
  receipts: StoredEvent[];
  /** Bound the release by the account and approval expiry in Unix milliseconds. */
  expiresAt: number;
}

/** Verify the selected member profile before reading its credential from custody. */
interface PersonalEvidence extends ReleaseEvidence
{
  /** Name the saved account generation and its private reference. */
  profile: NonNullable<ReturnType<typeof foldConnection>['data']>;
  /** Recheck the provider settings when a verified profile supplied them. */
  oauth: Awaited<ReturnType<typeof selectedPersonalAccount>>;
}

/** Keep the company account check tied to the approved routine run. */
interface CompanyEvidence extends ReleaseEvidence
{
  /** Confirm the run and its frozen account before recording an audit. */
  company: Awaited<ReturnType<typeof routineCompanyReleaseFacts>>;
  /** Verify the same company settings and account expiry at the point of use. */
  oauth: Pick<CompanyEvidence['company'], 'expiresAt' | 'configurationCurrent'>;
}

/** Keep the checked lease and the evidence collected for that request together. */
export interface PreparedCredentialRelease
{
  /** Identify the single tool call authorised to use the account. */
  release: CredentialRelease;
  /** Retain the observed positions so a later change can invalidate this permission. */
  evidence: PersonalEvidence | CompanyEvidence;
}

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

/** Compare a supplied release with the independently authenticated requester and decision. */
export interface CredentialAuditRequest extends SelectionDependencies
{
  /** Require the approved owner to be the member making this request. */
  requesterId: string;
  /** Read the exact decision saved for this release. */
  decisionId: string;
  /** Validate these fields against the decision before requesting access. */
  release: CredentialRelease;
}

/** Provide only the lock, private account reader and settings needed during delivery. */
export type CredentialBrokerServices = Pick<PersonalCredentialDispatch,
  'db' | 'custody' | 'loadConfiguration'>;

/** Bind the permission check and one-use sender to the same decision. */
export type CredentialDelivery = Pick<CredentialSendRequest,
  'decisionId' | 'prepareAccess' | 'sendAccess'>;
