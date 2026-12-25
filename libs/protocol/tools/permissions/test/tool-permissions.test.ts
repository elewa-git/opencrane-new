/** @file Check which parts of a personal tool choice the member can send or read. */
import { assert, it } from 'vitest';

import {
  personalToolChoiceSchema, personalToolPermissionsSchema,
} from '@opencrane/protocol-tools-permissions';

const commandId = 'c642399b-1fbd-415b-b413-7ae1805dd699';
const toolName = 'lookup';
const ask = 'ask';
const command = { commandId, toolName, mode: ask, expectedSequence: 0 } as const;

/** Reject attempts to choose another member or server through the request body. */
function commandFields()
{
  const parsed = personalToolChoiceSchema.parse(command);
  assert.deepEqual(parsed, command);
  const member = { ...command, memberId: 'another' };
  const server = { ...command, serverId: 'another' };
  const missing = { toolName, mode: ask, expectedSequence: 0 };
  const badId = { ...command, commandId: 'not-a-uuid' };
  const negative = { ...command, expectedSequence: -1 };
  const fraction = { ...command, expectedSequence: 1.5 };
  const cleared = { ...command, mode: null };
  for (const input of [member, server, missing, badId, negative, fraction, cleared])
  {
    const checked = personalToolChoiceSchema.safeParse(input);
    assert.isFalse(checked.success);
  }
}

/** Check that an empty personal setting is readable even before the first choice. */
function permissionRows()
{
  const choices = ['allow', 'ask', 'block', null] as const;
  for (const mode of choices)
  {
    const row = { toolName, mode, sequence: 0 };
    const reply = { rows: [row] };
    const checked = personalToolPermissionsSchema.parse(reply);
    assert.deepEqual(checked, reply);
  }
  const row = { toolName, mode: ask, sequence: 1 };
  const extra = { rows: [row], memberId: 'alice' };
  const badRow = { rows: [{ ...row, commandId }] };
  for (const input of [extra, badRow])
  {
    const result = personalToolPermissionsSchema.safeParse(input);
    assert.isFalse(result.success);
  }
}

it('requires a command id and sequence without trusting a supplied member or server id', commandFields);
it('reports a missing choice separately from all three saved modes', permissionRows);
