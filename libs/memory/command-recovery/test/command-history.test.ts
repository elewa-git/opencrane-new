/** @file Check the identity and stream position used to recover a Memory receipt. */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { it } from 'vitest';

import { serverEvent } from '@opencrane/event-store-commands/server-event';
import type { StoredEvent } from '@opencrane/event-store/contract';

import { commandHistory, commandReference } from '../src/command-history.ts';
import type { CommandLookup, PrincipalKind } from '../src/command-history.types.ts';

const silo = 'test';
const scopeId = 'shared';
const requester = 'alex';
const commandId = 'save';
const subject = 'scope-shared';

/** Keep these example event values independent of the implementation. */
const writtenEvent = 'memory.written';
const writer = {
  human: 'human',
  agent: 'agent',
} as const;

/** Use the same identifiers for human and agent commands to pin the distinction. */
function saved(sequence: number, kind: PrincipalKind, id = requester, owner = silo): StoredEvent
{
  const principal = { kind, id };
  const fields = { silo: owner, subject, commandId, principal, type: writtenEvent, data: {} };
  return { sequence, event: serverEvent(fields) };
}

/** Let the reader start with the requested sequence before the store supplies its results. */
function sourceFor(rows: StoredEvent[], firstSequence = 1, deadline?: number)
{
  async function* readStream(stream: string, start?: number, until?: number)
  {
    assert.equal(stream, subject);
    assert.equal(start, firstSequence);
    if (deadline !== undefined)
      assert.equal(until, deadline);
    await setImmediate();
    yield* rows;
  }

  return { silo, store: { readStream } };
}

/** The check inside a write must retain the caller's deadline and read only missing rows. */
async function readsSuffix()
{
  const prior = [saved(5, writer.human)];
  const expected = saved(7, writer.agent);
  const deadline = performance.now() + 100;
  const source = sourceFor([saved(6, writer.agent, 'other'), expected], 6, deadline);
  const lookup: CommandLookup = { scopeId, requester, commandId, principalKind: writer.agent };
  const result = await commandHistory(source, lookup, deadline, prior);
  assert.equal(result.original, expected);
  assert.equal(result.rows.length, 3);
  assert.equal(prior.length, 1);
}

/** A request without an explicit principal kind must still recover a human receipt. */
async function recoversHumanCommand()
{
  const expected = saved(2, writer.human);
  const source = sourceFor([saved(1, writer.agent), expected]);
  const lookup = { scopeId, requester, commandId };
  const result = await commandHistory(source, lookup);
  assert.equal(result.original, expected);
  const human = commandReference(silo, scopeId, requester, commandId);
  const agent = commandReference(silo, scopeId, requester, commandId, writer.agent);
  assert.notEqual(human, agent);
}

/** A matching id in another silo is a failed read even if an earlier row matched. */
async function refusesAnotherSilo()
{
  const source = sourceFor([saved(1, writer.human), saved(2, writer.human, requester, 'another-silo')]);
  const lookup = { scopeId, requester, commandId };
  const result = commandHistory(source, lookup);
  await assert.rejects(result, { message: /Wrong silo/u });
}

it('extends the known history for the original agent within the write deadline', readsSuffix);
it('separates human and agent receipts for the same request id', recoversHumanCommand);
it('refuses a history containing a row from another silo', refusesAnotherSilo);
