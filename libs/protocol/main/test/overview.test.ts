import { expect, it } from 'vitest';
import { isOverviewReply } from '../src/index.ts';

/** Keep optional viewer data opaque while requiring both menu inputs on a page. */
function _checkPage()
{
  const page = {
    rows: [], next: null, sources: [], viewer: null, capabilities: null, allClear: false,
  };
  expect(isOverviewReply(page)).toBe(true);
  expect(isOverviewReply({ ...page, next: 'second' })).toBe(true);
  expect(isOverviewReply({ ...page, next: 4 })).toBe(false);
  expect(isOverviewReply({ ...page, rows: {} })).toBe(false);
  expect(isOverviewReply({ ...page, sources: 'unknown' })).toBe(false);
  const empty = { rows: [], sources: [], next: null };
  expect(isOverviewReply({ ...empty, viewer: { role: 'owner' } })).toBe(false);
  expect(isOverviewReply({ ...empty, capabilities: {} })).toBe(false);
  expect(isOverviewReply(null)).toBe(false);
}

it('checks the lists, cursor and menu fields before reading an overview', _checkPage);
