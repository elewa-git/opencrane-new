import { assert, it } from 'vitest';

import { buildOverview } from '../src/rows.ts';
import type { OverviewSource } from '../src/rows.types.ts';

/** Use a fixed cursor so a change to both encoding and decoding cannot hide a broken link. */
const savedCursor =
  'WyIyMjk3ZmE3ZWI0YjI2ZDc5ZDA4MjhkZTM4YjFhZDUxOTcyMTQ3YjBjZTg3ZThhYTUwMWEx' +
  'MTdkOGVkZjgwYzM5IiwidW5rbm93biIsbnVsbCwicHJvdmlkZXJzIiwibW9kZWwtYSJd';

// Preserve the wire values from the page that produced the recorded cursor.
const wire = {
  Current: 'current',
  ShowEvidence: 'view_evidence',
  Check: 'check_status',
} as const;

const cursorSource: OverviewSource = {
  name: 'providers',
  status: wire.Current,
  checkedAt: '2026-02-01T00:00:00.000Z',
  checkpoint: 12,
  rows: [
    {
      source: 'providers',
      id: 'model-b',
      sourceId: 'connection-b',
      priority: 'ready',
      eventAt: '2026-01-01T00:00:00.000Z',
      revision: 3,
      action: wire.ShowEvidence,
      href: '/org/models',
    },
    {
      source: 'providers',
      id: 'model-a',
      sourceId: 'connection-a',
      priority: 'unknown',
      eventAt: null,
      revision: 4,
      action: wire.Check,
      href: '/org/models',
    },
  ],
};

function resumeCheckedSource()
{
  const sources = [cursorSource];
  const first = buildOverview(sources, 1);
  const second = buildOverview(sources, 1, savedCursor);
  assert.strictEqual(first.next, savedCursor);
  assert.strictEqual(first.rows[0]?.id, 'model-a');
  assert.strictEqual(second.rows[0]?.id, 'model-b');
  assert.isNull(second.next);
}

function rejectStaleSource()
{
  const later = { ...cursorSource, checkpoint: 13 };
  const sources = [later];
  function resumePreviousPage()
  {
    return buildOverview(sources, 1, savedCursor);
  }
  assert.throws(resumePreviousPage, 'Invalid overview cursor');
}

function rejectMalformedCursor(value: string)
{
  const sources = [cursorSource];
  function openPage()
  {
    return buildOverview(sources, 1, value);
  }
  assert.throws(openPage, 'Invalid overview cursor');
}

it('resumes a recorded page after the last displayed source and priority', resumeCheckedSource);
it('rejects the same cursor after a source checkpoint changes', rejectStaleSource);
it.each(['!', 'e30', 'W10', 'bnVsbA'])('refuses a malformed overview cursor %s', rejectMalformedCursor);
