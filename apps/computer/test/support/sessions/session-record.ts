/** @file Read the instructions given to a session after checking that they are text. */

import { z } from 'zod';

import { record as jsonRecord } from '../../../src/codex/http.ts';
import type { JsonObject } from '../../../src/json/message.types.ts';

const instruction = z.string();
const instructionsSchema = z.looseObject({
  /** File holding the approved personality. */
  model_instructions_file: instruction.optional(),
  /** Rules the Computer adds to every session. */
  developer_instructions: instruction.optional(),
});

/** A session configuration whose instructions have been checked. */
type SessionRecord = JsonObject & Pick<z.output<typeof instructionsSchema>,
  'model_instructions_file' | 'developer_instructions'>;

/** Reject instructions that are not text before a test compares them. */
export function record<Value>(value: Value): SessionRecord
{
  const saved = jsonRecord(value);
  const checked = instructionsSchema.parse(saved);
  const instructions: SessionRecord = {};
  if (checked.model_instructions_file !== undefined)
    instructions.model_instructions_file = checked.model_instructions_file;
  if (checked.developer_instructions !== undefined)
    instructions.developer_instructions = checked.developer_instructions;
  return Object.assign(instructions, saved, instructions);
}
