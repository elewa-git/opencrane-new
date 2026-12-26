/** @file Check the stored tool choice and which rule applies to the next call. */
import { assert, it } from 'vitest';

import { effectiveToolMode, personalToolChoiceDataSchema } from '@opencrane/events-tools-permissions';

const allow = 'allow';
const ask = 'ask';
const block = 'block';
const choices = [allow, ask, block] as const;

/** Cover every administrator and member pair, including an absent or cleared choice. */
function compareModes()
{
  const expected = [
    [allow, ask, block],
    [ask, ask, block],
    [block, block, block],
  ] as const;
  for (const [adminIndex, admin] of choices.entries())
  {
    const absent = effectiveToolMode(admin);
    const cleared = effectiveToolMode(admin, null);
    assert.equal(absent, admin);
    assert.equal(cleared, admin);
    const row = expected[adminIndex];
    assert.isDefined(row);
    for (const [memberIndex, member] of choices.entries())
    {
      const mode = effectiveToolMode(admin, member);
      assert.equal(mode, row[memberIndex]);
    }
  }
}

/** Keep the command id outside the saved data and require both server and member. */
function savedChoice()
{
  const fields = { toolName: 'lookup', mode: ask, expectedSequence: 0 } as const;
  const selected = { ...fields, memberId: 'alice', serverId: 'notes' };
  const commandId = 'c642399b-1fbd-415b-b413-7ae1805dd699';
  const foreign = { ...selected, commandId };
  const missingMember = { ...fields, serverId: 'notes' };
  const missingServer = { ...fields, memberId: 'alice' };
  const result = personalToolChoiceDataSchema.parse(selected);
  assert.deepEqual(result, selected);
  for (const input of [foreign, missingMember, missingServer])
  {
    const checked = personalToolChoiceDataSchema.safeParse(input);
    assert.isFalse(checked.success);
  }
}

it('applies the stricter of the two choices to a call', compareModes);
it('stores the member and server with the selected mode', savedChoice);
