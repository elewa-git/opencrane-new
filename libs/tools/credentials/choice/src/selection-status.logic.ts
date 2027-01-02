/**
 * @file Decide how a chosen account is described to the member and to a turn.
 *
 * A status only describes an account. It never releases the account's credential.
 */
import { personalProfileMetadataSchema } from '@opencrane/protocol-tools-personal';
import { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';

/** Reuse the status values that account pages already show. */
export const profileStatus = personalProfileMetadataSchema.shape.status.enum;

/** Decide whether a saved account can serve the next call or only appear in connection notices. */
export const ConnectionSelectionStatus = {
  /** No current selection with sufficient access and matching account evidence exists. */
  Unavailable: profileStatus.unavailable,
  /** The saved key still needs identity verification before use. */
  SavedUnverified: profileStatus.saved_unverified,
  /** The OAuth account is renewable. A turn must still wait for a fresh token. */
  RefreshRequired: 'refresh_required',
  /** The account matches the selected identity and its token is current. */
  Verified: profileStatus.verified,
} as const;

type AccountEvidence = NonNullable<Awaited<ReturnType<typeof selectedPersonalAccount>>>;

/** Show renewal only in notices and refuse all accounts after the server review expires. */
export function accountStatus(account: AccountEvidence, serverExpiresAt: number, includeExpiredOAuth: boolean)
{
  if (Date.now() >= serverExpiresAt) {
    return ConnectionSelectionStatus.Unavailable;
  }
  if (Date.now() < account.expiresAt) {
    return ConnectionSelectionStatus.Verified;
  }
  // Describe expected renewal only for status reads. This result never permits token release.
  if (includeExpiredOAuth && 'refreshable' in account && account.refreshable) {
    return ConnectionSelectionStatus.RefreshRequired;
  }
  return ConnectionSelectionStatus.Unavailable;
}
