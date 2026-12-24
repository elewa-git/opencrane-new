import { assert, expect, it } from 'vitest';
import { memoryChangeTargetSchema } from '../src/memory/changes.ts';
import {
  inputSchema as memoryCorrectionCommandSchema, memoryAgentCorrectionCommandSchema,
} from '../src/memory/correct.ts';
import { forgetInput as memoryForgetCommandSchema } from '../src/memory/forget.ts';
import { commandInput } from '@opencrane/protocol-memory-save';

const target = { scopeId: 'personal', memoryId: 'fact_1' };
const deletion = { commandId: 'change-1', expectedRevision: 1 };
const correction = {
  ...deletion,
  text: 'Use the short name',
  kind: 'preference',
  pinned: false,
  expiresAt: null,
};

/** The access check resolves the scope after the path itself has been checked. */
function acceptsTarget()
{
  expect(memoryChangeTargetSchema.parse(target)).toEqual(target);
}

/** Neither path may ignore extra keys or treat an invalid fact id as a missing one. */
function refusesTarget()
{
  const invalid = [
    null,
    { scopeId: 1, memoryId: target.memoryId },
    { scopeId: target.scopeId },
    { ...target, memoryId: 'bad/id' },
    { ...target, requester: 'someone-else' },
  ];
  for (const candidate of invalid)
    expect(memoryChangeTargetSchema.safeParse(candidate).success).toBe(false);
}

/** Only an agent supplies the facts that were loaded for its correction. */
function checksDependencies()
{
  const agent = { ...correction, dependsOn: [] };
  const malformed = { ...agent, dependsOn: [target] };
  expect(memoryCorrectionCommandSchema.parse(correction)).toEqual(correction);
  expect(memoryCorrectionCommandSchema.safeParse(agent).success).toBe(false);
  expect(memoryAgentCorrectionCommandSchema.safeParse(correction).success).toBe(false);
  expect(memoryAgentCorrectionCommandSchema.parse(agent)).toEqual(agent);
  expect(memoryAgentCorrectionCommandSchema.safeParse(malformed).success).toBe(false);
}

/** A deletion accepts only the command id and the expected revision. */
function checksDeletion()
{
  expect(memoryForgetCommandSchema.parse(deletion)).toEqual(deletion);
  expect(memoryForgetCommandSchema.safeParse(correction).success).toBe(false);
}

it('accepts a scope and a fact id on both command paths', acceptsTarget);
it('refuses incomplete or ambiguous fact paths', refusesTarget);
it('keeps agent dependencies out of a human correction', checksDependencies);
it('keeps a deletion separate from a correction', checksDeletion);

const newFact = {
  commandId: 'save-one',
  kind: 'fact' as const,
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
