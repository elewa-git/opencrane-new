/** @file Classify failures for member and account reads without disclosing private data. */
import { AuthorisationUnavailable } from '@opencrane/authz';
import { isEventStoreUnavailable } from '@opencrane/event-store';
import { AuthorityApplying } from '@opencrane/people';
import { QueryDeadlineExceeded } from '@opencrane/projections';
import { z } from 'zod';

/** Describe read failures without logging dependency messages or private data. */
export function memberReadFailure(error: unknown) {
  if (isEventStoreUnavailable(error)) return 'event_store_unavailable';
  if (error instanceof AuthorisationUnavailable) return 'iam_unavailable';
  if (error instanceof QueryDeadlineExceeded) return 'database_timeout';
  if (error instanceof AuthorityApplying) return 'membership_applying';
  if (error instanceof z.ZodError) return 'invalid_stored_data';
  if (error instanceof Error) {
    const code: unknown = Reflect.get(error, 'code');
    const severity: unknown = Reflect.get(error, 'severity');
    if (typeof severity === 'string' && typeof code === 'string' && /^[A-Z0-9]{5}$/u.test(code)) {
      return code;
    }
    if (error.message === 'IAM unavailable') return 'iam_unavailable';
    if (error.message === 'Members feed unavailable') return 'members_feed_unavailable';
    if (error.message === 'Query read timeout') return 'database_timeout';
    if (error.message === 'Member content unavailable') return 'member_content_unavailable';
    if (error.message === 'Member groups exceed read limit') return 'member_group_limit';
  }
  return 'unexpected_error';
}
