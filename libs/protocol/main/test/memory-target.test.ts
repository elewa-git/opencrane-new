import { expect, it } from 'vitest';
import { memoryChangeTargetSchema } from '../src/memory/changes.ts';
import {
  inputSchema as memoryCorrectionCommandSchema, memoryAgentCorrectionCommandSchema,
} from '../src/memory/correct.ts';
import { forgetInput as memoryForgetCommandSchema } from '../src/memory/forget.ts';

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
