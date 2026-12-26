/** @file Check the text that saved conversations, commands and approvals may contain. */
import { assert, it } from 'vitest';
import { z } from 'zod';
import { getEventDefinition } from '@opencrane/events/event-lookup';

const conversationTypes = [
  'message.posted', 'agent.message_delta', 'agent.message_completed',
  'agent.reasoning_summarised', 'conversation.child_result_published',
];
const commandRan = 'agent.command_ran';
const approval = 'tool.approval_requested';
const routine = 'routine.created';
const tooManyCharacters = 1_048_577;
const routineFields = z.record(z.string(), z.json());
const storageTypes = [...conversationTypes, commandRan, approval, routine];

function plaintextConversation(type: string)
{
  const definition = getEventDefinition(type);
  assert.isDefined(definition);
  const { ciphertext: _ciphertext, keyId: _keyId, ...identity } = definition.example;
  const data = { ...identity, utterance: 'A restored conversation is readable.' };
  const valid = definition.dataSchema.safeParse(data);
  assert.isTrue(valid.success);

  const mixed = { ...data, ciphertext: 'old encrypted data' };
  const mixedResult = definition.dataSchema.safeParse(mixed);
  assert.isFalse(mixedResult.success);

  const oversized = { ...data, utterance: 'x'.repeat(tooManyCharacters) };
  const oversizedResult = definition.dataSchema.safeParse(oversized);
  assert.isFalse(oversizedResult.success);
}
it.each(conversationTypes)('%s stores bounded, explicitly named conversation prose',
  plaintextConversation);

function refusesStorageUnsafeProse(type: string)
{
  const entry = getEventDefinition(type);
  assert.isDefined(entry);
  const example = entry.example;

  function withInvalidText(text: string)
  {
    if (type === commandRan)
      return { ...example, view: { preview: text } };
    if (type === approval)
      return { ...example, review: text };
    if (type === routine) {
      const fields = routineFields.parse(example['definition']);
      return { ...example, definition: { ...fields, instructions: text } };
    }
    return { ...example, utterance: text };
  }

  for (const character of ['\u0000', '\ud800', '\udfff']) {
    const text = `private-text${character}after`;
    const data = withInvalidText(text);
    const result = entry.dataSchema.safeParse(data);
    assert.isFalse(result.success);
  }
}
it.each(storageTypes)('%s refuses text PostgreSQL JSONB cannot store', refusesStorageUnsafeProse);
