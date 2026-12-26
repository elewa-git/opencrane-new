/** @file Pin the saved JSON format that links tool approvals to exact argument bytes. */
import { execFileSync } from 'node:child_process';

import { assert, it } from 'vitest';

import { losslessJson } from '../src/lossless-json.ts';

/** Load both public entry points without a bundler or a test runner in the child process. */
function loadsEntrypoints()
{
  const source = "import '@opencrane/events/lossless-json'; " +
    "import { sha256Hex } from '@opencrane/events/digest'; " +
    "process.stdout.write(sha256Hex('abc'));";
  const args = ['--experimental-strip-types', '--input-type=module', '--eval', source];
  const options = { encoding: 'utf8' } as const;
  const output = execFileSync(process.execPath, args, options);
  assert.strictEqual(output, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
}

/** Keep object keys in UTF-16 order, independent of arrival order. */
function sortsObjectKeys()
{
  const source = '{ "z": [9007199254740993,1.0,1e0,-0], "a":"\\u0061\\n", "𐀀":true,"":null }';
  const value = losslessJson(source);
  const expected = '{"a":"a\\n","z":[9007199254740993,1.0,1e0,-0],"𐀀":true,"":null}';
  assert.equal(value.canonical, expected);
  const reversed = losslessJson('{"b":2,"a":1}');
  const sorted = losslessJson('{"a":1,"b":2}');
  assert.equal(reversed.digest, '43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777');
  assert.equal(reversed.digest, sorted.digest);
}

/** Distinguish strings from numbers, even beyond JavaScript's integer precision. */
function preservesNumberText()
{
  const inputs = ['1', '1.0', '1e0', '-0', '0', '"1"', '9007199254740992', '9007199254740993'];
  const digests = new Set<string>();
  for (const raw of inputs)
  {
    const result = losslessJson(raw);
    assert.equal(result.canonical, raw);
    digests.add(result.digest);
  }
  assert.equal(digests.size, inputs.length);
}

/** Treat each decoded control character the same as its JSON escape. */
function encodesControlCharacters()
{
  for (let index = 0; index < 32; index++)
  {
    const code = index.toString(16);
    const source = '"\\u' + code.padStart(4, '0') + '"';
    const decoded = losslessJson(source);
    const character = String.fromCharCode(index);
    assert.equal(decoded.canonical, JSON.stringify(character));
  }
}

/** Require a single well-formed value without duplicate or unsafe property names. */
function refusesInput(text: string)
{
  /** Read the supplied bytes exactly as received. */
  function read()
  {
    losslessJson(text);
  }
  assert.throws(read);
}

/** Allow exactly the existing number of nested arrays around a scalar. */
function boundsNesting()
{
  const deepest = '['.repeat(64) + 'false' + ']'.repeat(64);
  const decoded = losslessJson(deepest);
  assert.equal(decoded.canonical, deepest);
  refusesInput('[' + deepest + ']');
}

const refused = [
  '{"a":1,"\\u0061":2}', '{"x":[{"a":1,"a":2}]}', '{"__proto__":1}', '{"x":{"constructor":0}}',
  '"\\ud800"', '"\\udc00"', '"\ud800"', '01', '1.', '1e', '[1,]', '{"a":1}x', '{"a":NaN}',
  '{"a":true,}', '{"a":}', '["\\q"]', '  ', 'true false',
];

it('loads both Node entrypoints without a bundler', loadsEntrypoints);
it('sorts keys by UTF-16 code units before producing a digest', sortsObjectKeys);
it('preserves the exact spelling of a number', preservesNumberText);
it('keeps escaped controls stable', encodesControlCharacters);
it('refuses nesting past the saved depth limit', boundsNesting);
it.each(refused)('refuses ambiguous or malformed JSON: %s', refusesInput);
