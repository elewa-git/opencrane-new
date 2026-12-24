import { assert, it } from 'vitest';
import { memoryChangeTargetSchema } from '../src/target.ts';
import {
  inputSchema as memoryCorrectionCommandSchema, memoryAgentCorrectionCommandSchema,
} from '../src/correct.ts';
import { forgetInput as memoryForgetCommandSchema } from '../src/forget.ts';

const target = { scopeId: 'personal', memoryId: 'fact_1' };
const deletion = { commandId: 'change-1', expectedRevision: 1 };
const wirePreference = 'preference' as const;
const correction = {
  ...deletion,
  text: 'Use the short name',
  kind: wirePreference,
  pinned: false,
  expiresAt: null,
};

/** The access check resolves the scope after the path itself has been checked. */
function acceptsTarget()
{
  const checked = memoryChangeTargetSchema.parse(target);
  assert.deepEqual(checked, target);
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
  for (const candidate of invalid) {
    const result = memoryChangeTargetSchema.safeParse(candidate);
    assert.isFalse(result.success);
  }
}

/** Only an agent supplies the facts that were loaded for its correction. */
function checksDependencies()
{
  const agent = { ...correction, dependsOn: [] };
  const malformed = { ...agent, dependsOn: [target] };
  const human = memoryCorrectionCommandSchema.parse(correction);
  assert.deepEqual(human, correction);
  const unexpectedReferences = memoryCorrectionCommandSchema.safeParse(agent);
  assert.isFalse(unexpectedReferences.success);
  const missingReferences = memoryAgentCorrectionCommandSchema.safeParse(correction);
  assert.isFalse(missingReferences.success);
  const assistant = memoryAgentCorrectionCommandSchema.parse(agent);
  assert.deepEqual(assistant, agent);
  const invalidReference = memoryAgentCorrectionCommandSchema.safeParse(malformed);
  assert.isFalse(invalidReference.success);
}

/** A deletion accepts only the command id and the expected revision. */
function checksDeletion()
{
  const checked = memoryForgetCommandSchema.parse(deletion);
  assert.deepEqual(checked, deletion);
  const withText = memoryForgetCommandSchema.safeParse(correction);
  assert.isFalse(withText.success);
}

/** Require a real revision number for either kind of change. */
function checksRevision()
{
  const revisions = [0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1];
  for (const expectedRevision of revisions) {
    const edit = { ...correction, expectedRevision };
    const remove = { ...deletion, expectedRevision };
    const refusedEdit = memoryCorrectionCommandSchema.safeParse(edit);
    const refusedRemoval = memoryForgetCommandSchema.safeParse(remove);
    assert.isFalse(refusedEdit.success);
    assert.isFalse(refusedRemoval.success);
  }
  const expectedRevision = Number.MAX_SAFE_INTEGER;
  const edit = { ...correction, expectedRevision };
  const remove = { ...deletion, expectedRevision };
  assert.isTrue(memoryCorrectionCommandSchema.safeParse(edit).success);
  assert.isTrue(memoryForgetCommandSchema.safeParse(remove).success);
}

it('accepts a scope and a fact id on both command paths', acceptsTarget);
it('refuses incomplete or ambiguous fact paths', refusesTarget);
it('keeps agent dependencies out of a human correction', checksDependencies);
it('keeps a deletion separate from a correction', checksDeletion);
it('requires a positive safe integer revision to correct or forget a fact', checksRevision);
