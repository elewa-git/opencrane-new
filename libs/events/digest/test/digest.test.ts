/** @file Verify that the shared digest functions keep saved request identities stable. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

import { assert, describe, it } from 'vitest';

import { hash, sha256Hex, sha256HexOfJson } from '../src/digest.ts';

/** Keep the old Node implementation as a reference for text and bytes. */
function oldHex(value: string | Uint8Array)
{
  const hasher = createHash('sha256');
  hasher.update(value);
  return hasher.digest('hex');
}

/** Run the JavaScript consumer against the same public modules used in deployment. */
function runModule(source: string)
{
  const args = ['--experimental-strip-types', '--input-type=module', '--eval', source];
  const options = { encoding: 'utf8' } as const;
  return execFileSync(process.execPath, args, options);
}

/** Resolve the public subpaths in a fresh Node process, without a bundler. */
function loadsEntrypoints()
{
  const source = "import { sha256Hex } from '@opencrane/events-digest'; " +
    "process.stdout.write(sha256Hex('abc'));";
  const output = runModule(source);
  assert.strictEqual(output, oldHex('abc'));
}

/** Check a published result independently of the development runtime. */
function matchesVector()
{
  const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.strictEqual(sha256Hex('abc'), expected);
  assert.strictEqual(hash('abc'), 'sha256:' + expected);
}

/** Include only the requested bytes when a view shares the underlying buffer. */
function checksInputs()
{
  const bytes = new Uint8Array([255, 0, 128, 97, 98, 99, 254]);
  const values = ['', 'plain text', 'Één 🏗️\u0000東京', bytes, bytes.subarray(1, 6)];
  for (const value of values)
    assert.strictEqual(sha256Hex(value), oldHex(value));
}

/** Keep the original object order and omit fields in the same way as JSON.stringify. */
function checksOrder()
{
  const value = { second: ['é', { z: 2, a: 1 }], first: { missing: undefined, nil: null } };
  const reordered = { first: value.first, second: value.second };
  const originalDigest = sha256HexOfJson(value);
  const reorderedDigest = sha256HexOfJson(reordered);
  assert.strictEqual(originalDigest, oldHex(JSON.stringify(value)));
  assert.strictEqual(reorderedDigest, oldHex(JSON.stringify(reordered)));
  assert.notStrictEqual(originalDigest, reorderedDigest);
}

/** A JavaScript client can still supply inputs that the TypeScript contract refuses. */
function checksFailures()
{
  const source = `
    import assert from 'node:assert/strict';
    import { sha256HexOfJson } from '@opencrane/events-digest';

    function hashesUndefined()
    {
      sha256HexOfJson(undefined);
    }
    function hashesBigInt()
    {
      sha256HexOfJson(1n);
    }
    assert.throws(hashesUndefined, TypeError);
    assert.throws(hashesBigInt, TypeError);
  `;
  runModule(source);
}

/** Keep file references and the shortened command identity compatible with saved records. */
function checksRecords()
{
  const fileBytes = Buffer.from('%PDF-1.7\nWillow-47\n', 'utf8');
  const providerIdentity = ['silo_fixed', 'provider_fixed', 'command_fixed'];
  const commandFields = ['silo_fixed', 'member_fixed', 'answer_fixed'];
  const commandIdentity = commandFields.join('\0');
  const commandDigest = sha256Hex(commandIdentity);
  const previousCommandDigest = oldHex(commandIdentity);
  assert.strictEqual(sha256Hex(fileBytes), oldHex(fileBytes));
  assert.strictEqual(sha256HexOfJson(providerIdentity), oldHex(JSON.stringify(providerIdentity)));
  assert.strictEqual(commandDigest.slice(0, 32), previousCommandDigest.slice(0, 32));
}

/** Exercise the three forms of input shared by Node services. */
function digestTests()
{
  it('loads the Node entrypoints without a bundler', loadsEntrypoints);
  it('matches the published SHA-256 abc vector', matchesVector);
  it('preserves strings, empty input, Unicode and exact byte ranges', checksInputs);
  it('hashes nested JSON in insertion order with the existing stringify rules', checksOrder);
  it('preserves stringify failure behaviour', checksFailures);
  it('preserves file bytes, provider references and command identity digests', checksRecords);
}

describe('shared SHA-256 hex digests', digestTests);
