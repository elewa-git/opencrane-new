/** @file Check horizontal tab movement without depending on the labels of a particular page. */

import { expect, it } from 'vitest';
import { nextTabIndex } from './next-tab';

const tabCount = 3;

function checkPosition(key: string, current: number, expected: number): void
{
  const position = nextTabIndex(key, current, tabCount);
  const result = expect(position);
  result.toBe(expected);
}

function firstAndLast(): void
{
  checkPosition('Home', 1, 0);
  checkPosition('End', 1, 2);
}

function wrapInBothDirections(): void
{
  checkPosition('ArrowLeft', 1, 0);
  checkPosition('ArrowRight', 1, 2);
  checkPosition('ArrowLeft', 0, 2);
  checkPosition('ArrowRight', 2, 0);
}

function keepOtherKeys(): void
{
  checkPosition('Tab', 1, -1);
}

it('moves directly to the first and last tabs', firstAndLast);
it('wraps past the first or last tab in either direction', wrapInBothDirections);
it('leaves unrelated keys to the active control', keepOtherKeys);
