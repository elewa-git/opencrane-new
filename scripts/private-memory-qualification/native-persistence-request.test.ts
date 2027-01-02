/** @file Check the instructions accepted over the private runner's input pipe. */
import { assert, it } from 'vitest';
import { persistenceRequest } from './native-persistence-request.ts';

const exampleTools = [
  'shell', 'file', 'browser', 'codeHost', 'externalMcp', 'skills', 'plugins', 'spawn',
] as const;
const validMarker = 'a'.repeat(48);

function acceptsOnlyKnownTools()
{
  for (const tool of exampleTools)
  {
    for (const length of [48, 128])
    {
      const command = { tool, canary: '0'.repeat(length) };
      assert.deepEqual(persistenceRequest.parse(command), command);
    }
  }
  const invalid = [
    null, [], {}, { tool: 'newTool', canary: validMarker }, { tool: exampleTools[0] },
    { held: false }, { stop: 1 }, { tool: exampleTools[0], canary: ['a'] },
  ];
  for (const command of invalid)
    assert.isFalse(persistenceRequest.safeParse(command).success);
  for (const canary of ['a'.repeat(47), '0'.repeat(129), 'G'.repeat(48)])
  {
    const command = { tool: exampleTools[0], canary };
    assert.isFalse(persistenceRequest.safeParse(command).success);
  }
}
it('requires a recognised tool and a lower-case hexadecimal marker', acceptsOnlyKnownTools);

function handlesControlFirst()
{
  const attempt = { tool: exampleTools[0], canary: validMarker };
  const check = { ...attempt, held: true };
  assert.deepEqual(persistenceRequest.parse(check), { held: true });
  const stop = { ...check, stop: true };
  assert.deepEqual(persistenceRequest.parse(stop), { stop: true });
}
it('honours stop before held and both before tool attempts', handlesControlFirst);
