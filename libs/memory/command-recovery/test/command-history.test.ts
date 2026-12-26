/** @file Check the identity and stream position used to recover a Memory receipt. */
import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { serverEvent } from '@opencrane/event-store/server-event';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { commandHistory, commandReference } from '../src/command-history.ts';
import type { PrincipalKind } from '../src/command-history.types.ts';

const silo = 'test';
const scopeId = 'shared';
const requester = 'alex';
const commandId = 'save';
const subject = 'scope-shared';

/** Use the same identifiers for human and agent commands to pin the distinction. */
function saved(sequence: number, kind: PrincipalKind, id = requester, owner = silo): StoredEvent
{
  const principal = { kind, id };
  const fields = { silo: owner, subject, commandId, principal, type: 'memory.written', data: {} };
  return { sequence, event: serverEvent(fields) };
}

/** Let the reader start with the requested sequence before the store supplies its results. */
function sourceFor(rows: StoredEvent[], firstSequence = 1, deadline?: number)
{
  async function* readStream(stream: string, start?: number, until?: number)
  {
    expect(stream).toBe(subject);
    expect(start).toBe(firstSequence);
    if (deadline !== undefined)
      expect(until).toBe(deadline);
    await setImmediate();
    yield* rows;
  }

  return { silo, store: { readStream } };
}

/** The check inside a write must retain the caller's deadline and read only missing rows. */
async function readsSuffix()
{
  const prior = [saved(5, 'human')];
  const expected = saved(7, 'agent');
  const deadline = performance.now() + 100;
  const source = sourceFor([saved(6, 'agent', 'other'), expected], 6, deadline);
  const lookup = { scopeId, requester, commandId, principalKind: 'agent' as const };
  const result = await commandHistory(source, lookup, deadline, prior);
  expect(result.original).toBe(expected);
  expect(result.rows).toHaveLength(3);
  expect(prior).toHaveLength(1);
}

/** A request without an explicit principal kind must still recover a human receipt. */
async function recoversHumanCommand()
{
  const expected = saved(2, 'human');
  const source = sourceFor([saved(1, 'agent'), expected]);
  const lookup = { scopeId, requester, commandId };
  const result = await commandHistory(source, lookup);
  expect(result.original).toBe(expected);
  const human = commandReference(silo, scopeId, requester, commandId);
  const agent = commandReference(silo, scopeId, requester, commandId, 'agent');
  expect(human).not.toBe(agent);
}

/** A matching id in another silo is a failed read even if an earlier row matched. */
async function refusesAnotherSilo()
{
  const source = sourceFor([saved(1, 'human'), saved(2, 'human', requester, 'another-silo')]);
  const lookup = { scopeId, requester, commandId };
  const result = commandHistory(source, lookup);
  await expect(result).rejects.toThrow('Wrong silo');
}

it('extends the known history for the original agent within the write deadline', readsSuffix);
it('separates human and agent receipts for the same request id', recoversHumanCommand);
it('refuses a history containing a row from another silo', refusesAnotherSilo);
