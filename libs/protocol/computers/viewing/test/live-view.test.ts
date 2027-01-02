import { assert, it } from 'vitest';
import { ViewCloseCode, ViewLeaseStatus, viewRequestHeader, viewRequestMarker } from '../src/lease-values.ts';
import { liveViewAdmissionSchema, viewLeaseNoticeSchema } from '../src/live-view.ts';

/** A ticket must be usable with the viewing session issued by Server. */
function _requireAdmission()
{
  const accepted = { ticket: 'ticket', sessionId: 'session' };
  const missingTicket = { sessionId: 'session' };
  const missingSession = { ticket: 'ticket' };
  const empty = { ...accepted, ticket: '' };
  assert.deepEqual(liveViewAdmissionSchema.parse(accepted), accepted);
  assert.isFalse(liveViewAdmissionSchema.safeParse(missingTicket).success);
  assert.isFalse(liveViewAdmissionSchema.safeParse(missingSession).success);
  assert.isFalse(liveViewAdmissionSchema.safeParse(empty).success);
}

/** Accept both ends of the interval even when Server's clock starts above zero. */
function _checkRemainingTime()
{
  const paused = { lease: 'paused' };
  const shortest = { lease: 'valid', at: 19, until: 20 };
  const longest = { lease: 'valid', at: 31, until: 1531 };
  for (const notice of [paused, shortest, longest])
    assert.deepEqual(viewLeaseNoticeSchema.parse(notice), notice);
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
    assert.isFalse(viewLeaseNoticeSchema.safeParse(notice).success);
}

it('checks the viewing ticket and session', _requireAdmission);
it('accepts a pause or one to 1500 milliseconds of access', _checkRemainingTime);
it('refuses malformed notices and stale or excessive time', _rejectUnsafeNotices);

/** Keep the browser and Server on the same two permission notices. */
function checkLeaseStatus()
{
  assert.deepEqual(ViewLeaseStatus, { Paused: 'paused', Valid: 'valid' });
  const closed = { lease: 'stopped' };
  const pending = { lease: 'proving' };
  assert.isFalse(viewLeaseNoticeSchema.safeParse(closed).success);
  assert.isFalse(viewLeaseNoticeSchema.safeParse(pending).success);
}

it('keeps internal access checks and shutdown off the viewing socket', checkLeaseStatus);

/** Keep the close codes understood by browsers that opened a view before an update. */
function checkAccessCloseCodes()
{
  const codes = { AccessChanged: 4003, AccessCheckFailed: 4503 };
  assert.deepEqual(ViewCloseCode, codes);
}

it('distinguishes a change in desktop access from a failed check', checkAccessCloseCodes);

/** Keep browser requests compatible with the two Server routes that require the marker. */
function _markViewingRequests()
{
  assert.equal(viewRequestHeader, 'x-opencrane-view');
  assert.equal(viewRequestMarker, '1');
}

it('marks desktop viewing and screenshot requests explicitly', _markViewingRequests);
