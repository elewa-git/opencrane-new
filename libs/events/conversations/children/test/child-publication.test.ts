/** @file Verify when an update sent from a child conversation needs a saved result. */
import { strictEqual } from 'node:assert/strict';
import { it } from 'vitest';

import { childResultPublishedDataSchema } from '../src/child-publication.ts';

const plainText = 'text';
const interimUpdate = 'interim';
const finalResult = 'final';

const common = {
  conversationId: 'parent',
  publishedBy: 'alice',
  childConversationId: 'child',
  reviewDigest: 'a'.repeat(64),
  utterance: 'Reviewed child result',
  contentType: plainText,
};
const source = { resultEventId: 'saved-result', resultPosition: 20, turnId: 'saved-turn' };
const partialSources = [
  { resultPosition: source.resultPosition, turnId: source.turnId },
  { resultEventId: source.resultEventId, turnId: source.turnId },
  { resultEventId: source.resultEventId, resultPosition: source.resultPosition },
  { resultEventId: source.resultEventId },
];

function acceptsPublication(publicationKind: string)
{
  const data = { ...common, ...source, publicationKind };
  const checked = childResultPublishedDataSchema.safeParse(data);
  strictEqual(checked.success, true);
}
it.each(['final', 'interim'])('accepts a sourced %s publication', acceptsPublication);

function acceptsHumanInterim()
{
  const data = { ...common, publicationKind: interimUpdate };
  const checked = childResultPublishedDataSchema.safeParse(data);
  strictEqual(checked.success, true);
}
it('accepts a human interim update without result references', acceptsHumanInterim);

function refusesPartialSource(publicationKind: string)
{
  for (const partial of partialSources)
  {
    const data = { ...common, ...partial, publicationKind };
    const checked = childResultPublishedDataSchema.safeParse(data);
    strictEqual(checked.success, false);
  }
}
it.each(['final', 'interim'])('refuses partial %s result references', refusesPartialSource);

function refusesFinalWithoutSource()
{
  const data = { ...common, publicationKind: finalResult };
  const checked = childResultPublishedDataSchema.safeParse(data);
  strictEqual(checked.success, false);
}
it('still requires a final result reference', refusesFinalWithoutSource);
