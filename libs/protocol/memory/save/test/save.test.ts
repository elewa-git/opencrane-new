/** @file Preserve new fact limits independently of correction and removal. */
import { assert, it } from 'vitest';
import { commandInput } from '../src/save.ts';

const wireFact = 'fact' as const;
const newFact = {
  commandId: 'save-one',
  kind: wireFact,
  text: 'Bring the printed agenda to the workshop.',
  pinned: false,
  expiresAt: null,
  sources: [],
  dependsOn: [],
};

function acceptsFact()
{
  const checked = commandInput.parse(newFact);
  assert.deepEqual(checked, newFact);
  const edit = { ...newFact, expectedRevision: 1 };
  assert.isFalse(commandInput.safeParse(edit).success);
  const missingId = { ...newFact, commandId: 'not/an/id' };
  assert.isFalse(commandInput.safeParse(missingId).success);
}

function checksDraftText()
{
  const text = commandInput.shape.text;
  const full = 'é'.repeat(2048);
  assert.isTrue(text.safeParse(full).success);
  assert.isFalse(text.safeParse(full + 'a').success);
  assert.isFalse(text.safeParse('').success);
  assert.isFalse(text.safeParse('Hidden\u0000marker').success);
  assert.isTrue(text.safeParse('First\nSecond\tThird').success);
}

function checksSavedReferences()
{
  const source = { conversationId: 'chat', messageId: 'message' };
  const dependency = { scopeId: 'a'.repeat(64), memoryId: 'fact', revision: 1 };
  const sources = Array.from<typeof source>({ length: 8 });
  sources.fill(source);
  const dependsOn = Array.from<typeof dependency>({ length: 32 });
  dependsOn.fill(dependency);
  const complete = { ...newFact, sources, dependsOn };
  assert.isTrue(commandInput.safeParse(complete).success);
  const extraSource = { ...complete, sources: [...sources, source] };
  const extraDependency = { ...complete, dependsOn: [...dependsOn, dependency] };
  assert.isFalse(commandInput.safeParse(extraSource).success);
  assert.isFalse(commandInput.safeParse(extraDependency).success);
}

it('accepts a new fact without an earlier revision', acceptsFact);
it('checks the draft by UTF-8 byte length and rejects unsupported controls', checksDraftText);
it('keeps the limits for sources and loaded fact revisions separate', checksSavedReferences);
