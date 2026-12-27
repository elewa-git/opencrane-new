/** @file Pin the revision and stream positions required before enabling managed calls. */
import { expect, expectTypeOf, it } from 'vitest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { providerSwitchOnCommandSchema } from '@opencrane/protocol-models-chat-default';
import { type ProviderSwitchOnCommand } from '@opencrane/protocol-models-chat-default/types';

const command = {
  commandId: 'enable-1',
  expectedRevision: 1,
  expectedProviderSequence: 0,
  expectedDrainSequence: 0,
};

/** A new connection can have no prior choice or pause at either position. */
function checksFirstRevision()
{
  const parsed = providerSwitchOnCommandSchema.parse(command);
  expect(providerSwitchOnCommandSchema.shape.commandId).toBe(recordIdSchema);
  expect(parsed).toStrictEqual(command);
  const parsedType = expectTypeOf(parsed);
  parsedType.toEqualTypeOf<ProviderSwitchOnCommand>();
  parsedType.toEqualTypeOf<typeof command>();
}

it('accepts a first revision with zero provider and pause positions', checksFirstRevision);

// Use the pause action independently to prove a switch-on command rejects extra fields.
const pauseWire = { Start: 'start' } as const;
const invalid = [
  { ...command, commandId: 'bad id' },
  { ...command, expectedRevision: 0 },
  { ...command, expectedProviderSequence: -1 },
  { ...command, expectedDrainSequence: Number.MAX_SAFE_INTEGER + 1 },
  { ...command, expectedProviderSequence: 1.25 },
  { ...command, expectedDrainSequence: undefined },
  { ...command, expectedRevision: '1' },
  { ...command, action: pauseWire.Start },
];

/** Do not turn a pause command or an incomplete position into permission to start calls. */
function rejectsInvalidCommand(input: (typeof invalid)[number])
{
  const result = providerSwitchOnCommandSchema.safeParse(input);
  expect(result.success).toBe(false);
}

it.each(invalid)('refuses an invalid switch-on command %j', rejectsInvalidCommand);
