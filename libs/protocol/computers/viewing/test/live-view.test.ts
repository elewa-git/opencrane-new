import { expect, it } from 'vitest';
import { ViewLeaseStatus } from '../src/lease-values.ts';
import { liveViewAdmissionSchema, viewLeaseNoticeSchema } from '../src/live-view.ts';

/** A ticket must be usable with the viewing session issued by Server. */
function _requireAdmission()
{
  const accepted = { ticket: 'ticket', sessionId: 'session' };
  const missingTicket = { sessionId: 'session' };
  const missingSession = { ticket: 'ticket' };
  const empty = { ...accepted, ticket: '' };
  expect(liveViewAdmissionSchema.parse(accepted)).toEqual(accepted);
  expect(liveViewAdmissionSchema.safeParse(missingTicket).success).toBe(false);
  expect(liveViewAdmissionSchema.safeParse(missingSession).success).toBe(false);
  expect(liveViewAdmissionSchema.safeParse(empty).success).toBe(false);
}

/** Accept both ends of the interval even when Server's clock starts above zero. */
function _checkRemainingTime()
{
  const paused = { lease: 'paused' };
  const shortest = { lease: 'valid', at: 19, until: 20 };
  const longest = { lease: 'valid', at: 31, until: 1531 };
  for (const notice of [paused, shortest, longest])
    expect(viewLeaseNoticeSchema.parse(notice)).toEqual(notice);
}

/** A malformed notice must never extend access to an old picture. */
function _rejectUnsafeNotices()
{
  const valid = { lease: 'valid', at: 31, until: 130 };
  const invalid = [
    { lease: 'paused', at: 0 },
    { lease: 'valid', at: 0 },
    { ...valid, at: -1 },
    { ...valid, at: 31.5 },
    { ...valid, until: 31 },
    { ...valid, until: 30 },
    { ...valid, until: 1532 },
    { ...valid, until: 129.5 },
    { ...valid, at: Number.MAX_SAFE_INTEGER, until: Number.MAX_SAFE_INTEGER + 1 },
    { ...valid, keep: true },
  ];
  for (const notice of invalid)
    expect(viewLeaseNoticeSchema.safeParse(notice).success).toBe(false);
}

it('checks the viewing ticket and session', _requireAdmission);
it('accepts a pause or one to 1500 milliseconds of access', _checkRemainingTime);
it('refuses malformed notices and stale or excessive time', _rejectUnsafeNotices);

/** Keep the browser and Server on the same two permission notices. */
function checkLeaseStatus()
{
  expect(ViewLeaseStatus).toEqual({ Paused: 'paused', Valid: 'valid' });
  const closed = { lease: 'stopped' };
  const pending = { lease: 'proving' };
  expect(viewLeaseNoticeSchema.safeParse(closed).success).toBe(false);
  expect(viewLeaseNoticeSchema.safeParse(pending).success).toBe(false);
}

it('keeps internal access checks and shutdown off the viewing socket', checkLeaseStatus);
