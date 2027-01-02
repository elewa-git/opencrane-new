/** @file Classify failures for member and account reads without disclosing private data. */

import { z } from 'zod';

import { AuthorisationUnavailable } from '@opencrane/authz/client';
import { isEventStoreUnavailable } from '@opencrane/event-store-nats-connection';
import { AuthorityApplying } from '@opencrane/people-access/paying-group';
import { QueryDeadlineExceeded } from '@opencrane/projections/db';

/** Match errors raised while the directory prepares a member's details. */
export const DirectoryError = {
  /** The permission service could not confirm that access has been applied. */
  Permissions: 'IAM unavailable',
  /** The read tables lack the expected member details. */
  MissingContent: 'Member content unavailable',
  /** The directory cannot safely return a partial group list. */
  GroupLimit: 'Member groups exceed read limit',
} as const;

/** Use fixed labels for diagnostics so dependency messages stay private. */
export const MemberReadFailure = {
  /** No member lookup is available for this request. */
  DependenciesMissing: 'dependencies_missing',
  /** A dependency did not answer before the whole request timed out. */
  DeadlineExceeded: 'deadline_exceeded',
  /** The event log could not answer a history or position check. */
  EventStore: 'event_store_unavailable',
  /** The permission service could not confirm access. */
  Permissions: 'iam_unavailable',
  /** A read of the PostgreSQL tables timed out. */
  DatabaseTimeout: 'database_timeout',
  /** The permission update for a member has yet to finish. */
  Applying: 'membership_applying',
  /** A saved value failed validation. */
  InvalidData: 'invalid_stored_data',
  /** The member feed could not identify the caller. */
  Feed: 'members_feed_unavailable',
  /** No matching content was available for the saved membership. */
  Content: 'member_content_unavailable',
  /** The person has more groups than the directory can show. */
  GroupLimit: 'member_group_limit',
  /** Use this when the error supplies no recognised public diagnostic. */
  Unexpected: 'unexpected_error',
} as const;

const failuresByMessage = new Map<string, string>([
  [DirectoryError.Permissions, MemberReadFailure.Permissions],
  ['Members feed unavailable', MemberReadFailure.Feed],
  ['Query read timeout', MemberReadFailure.DatabaseTimeout],
  [DirectoryError.MissingContent, MemberReadFailure.Content],
  [DirectoryError.GroupLimit, MemberReadFailure.GroupLimit],
]);

/** Only return a PostgreSQL error code if the driver also supplied a severity. */
function databaseCode(error: Error)
{
  if (!('code' in error) || typeof error.code !== 'string')
    return undefined;
  if (!('severity' in error) || typeof error.severity !== 'string')
    return undefined;
  if (/^[A-Z0-9]{5}$/u.test(error.code))
    return error.code;
  return undefined;
}

/** Describe read failures without logging dependency messages or private data. */
export function memberReadFailure(error: Error | undefined)
{
  if (!error)
    return MemberReadFailure.Unexpected;
  if (isEventStoreUnavailable(error))
    return MemberReadFailure.EventStore;
  if (error instanceof AuthorisationUnavailable)
    return MemberReadFailure.Permissions;
  if (error instanceof QueryDeadlineExceeded)
    return MemberReadFailure.DatabaseTimeout;
  if (error instanceof AuthorityApplying)
    return MemberReadFailure.Applying;
  if (error instanceof z.ZodError)
    return MemberReadFailure.InvalidData;
  const code = databaseCode(error);
  return code ?? failuresByMessage.get(error.message) ?? MemberReadFailure.Unexpected;
}
