/** @file Compare the browser check with independent examples of saved record identifiers. */
import { expect, it } from 'vitest';

import { isPublicationIdentifier } from '../src/record-id.ts';

const valid = ['x', 'Review_01-AB', 'a'.repeat(200)];
const invalid = [
  null, '', 'a'.repeat(201), 'two words', ' id', 'id ', 'x/y', 'x%2Fy', 'x.y',
  'x?y', 'x#y', 'x\ny', 'x\u0000y', 'é', 'K',
];

function acceptsSavedIdentifier(value: string)
{
  expect(isPublicationIdentifier(value)).toBe(true);
}

function rejectsInvalidIdentifier(value: string | null)
{
  expect(isPublicationIdentifier(value)).toBe(false);
}

it.each(valid)('accepts a saved identifier %j', acceptsSavedIdentifier);
it.each(invalid)('rejects an unusable identifier %j', rejectsInvalidIdentifier);
