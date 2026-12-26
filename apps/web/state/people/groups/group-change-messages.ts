/** @file Describe a membership command without exposing names after the reviewer loses access. */

import { MembershipAction, type PendingChange } from './requests/groups.types';

/** Tell the reviewer which original request a status check follows. */
export function checkingMessage(change: PendingChange, groupName: string): string
{
  if (change.action === MembershipAction.Remove)
    return `Checking the removal for ${change.displayName} from ${groupName}…`;
  return `Checking the addition for ${change.displayName}…`;
}

/** Identify the person being added when the same request is sent or checked again. */
export function addingMessage(displayName: string, groupName: string): string
{
  return `Adding ${displayName} to ${groupName}…`;
}

/** Identify a retry while keeping the original command and member together. */
export function resendingMessage(change: PendingChange, groupName: string): string
{
  if (change.action === MembershipAction.Remove)
    return `Sending the same removal request for ${change.displayName}…`;
  return addingMessage(change.displayName, groupName);
}

/** Keep the saved change visible until both membership and access agree. */
export function applyingMessage(change: PendingChange, groupName: string): string
{
  if (change.action === MembershipAction.Remove)
    return `Still applying the removal for ${change.displayName}`;
  return addingMessage(change.displayName, groupName);
}

/** Explain an uncertain result without suggesting that the person should submit it again. */
export function unconfirmedMessage(change: PendingChange | undefined): string
{
  if (change?.action === MembershipAction.Remove)
    return "Couldn't confirm the removal";
  return "Couldn't confirm the addition";
}

/** Name the change only after the two status checks have confirmed it. */
export function confirmedMessage(change: PendingChange, groupName: string): string
{
  if (change.action === MembershipAction.Remove)
    return `Removed ${change.displayName} from ${groupName}`;
  return `Added ${change.displayName} to ${groupName}`;
}

/** Identify the refused command even after the review drawer closes. */
export function refusedMessage(change: PendingChange | undefined): string
{
  if (change?.action === MembershipAction.Add)
    return 'This addition was refused. Nothing changed.';
  return 'This removal was refused. Nothing changed.';
}

/** Explain the next step after the store has withdrawn all private details. */
export function accessChangedDetail(status: number | undefined): string
{
  if (status === 401)
    return 'Group details were cleared. Your session ended. Sign in again to continue.';
  return 'Group details were cleared. Managing groups needs the Owner or Admin role.';
}
