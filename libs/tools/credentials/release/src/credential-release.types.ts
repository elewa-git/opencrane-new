/** @file Describe the live checks and saved evidence needed to release a tool credential. */

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { CredentialRelease } from '@opencrane/events-tools-credentials/types';
import type { foldConnection } from '@opencrane/tools-credentials-history/personal';
import type { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';
import type { SelectionDependencies } from '@opencrane/tools-credentials-choice/types';

import type { routineCompanyReleaseFacts } from '@opencrane/tools-credentials-routine-release';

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
