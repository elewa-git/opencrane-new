/** @file Explain ownership changes using the latest owner list and the saved change. */

import type { OwnershipChange, OwnershipOwner } from '@opencrane/protocol-people-ownership/types';
import { ownerMatchesMemberId } from '../../../../../state/people/ownership/ownership.store';

const missingMemberId = '';

/** Show the saved time in UTC and omit a missing or invalid date. */
export function ownershipRecordedAt(change: OwnershipChange | undefined): string
{
  if (!change)
    return '';
  const date = new Date(change.recordedAt);
  if (Number.isNaN(date.getTime()))
    return '';
  const format = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  return format.format(date) + ' UTC';
}

/** Use the confirmed owner’s name when known and their ID otherwise. */
export function transferSuccessMessage(
  change: OwnershipChange | undefined,
  owners: OwnershipOwner[],
): string
{
  const memberId = change?.data.memberId ?? missingMemberId;
  const matchesSuccessor = ownerMatchesMemberId(memberId);
  const successor = owners.find(matchesSuccessor);
  const displayName = successor?.displayName ?? memberId;
  return `${displayName} is now an owner`;
}

/** Describe the current organisation’s owner count only when it is available. */
export function ownershipOwnerSummary(
  organisationName: string,
  ready: boolean,
  ownerCount: number,
): string
{
  if (!ready)
    return `${organisationName} · ownership unavailable`;
  if (ownerCount === 1)
    return `${organisationName} · 1 owner`;
  return `${organisationName} · ${ownerCount} owners`;
}
