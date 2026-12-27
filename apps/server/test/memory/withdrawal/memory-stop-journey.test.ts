/** @file Check delivery of Stop and replay of a withdrawn Memory turn after reconnect. */

import { AssertionError } from 'node:assert';
import * as childProcess from 'node:child_process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { natsFixture } from '@opencrane/nats-broker-fixture';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import { memoryJourney } from '../../../../../scripts/private-memory-qualification/memory-journey.ts';
import { stopInvalidatedMemory } from '../../../src/memory/turns/stop.ts';
import type { StopResult } from '../../../src/memory/turns/stop.types.ts';
import {
  changes, conversationId, correction, Field, removal, Target, withdrawnTurn,
} from './examples.ts';

vi.mock('node:child_process', { spy: true });
vi.mock('../../../src/memory/turns/stop.ts', { spy: true });
vi.mock('@opencrane/conversations-history-summary', { spy: true });
const actualStop = await vi.importActual<typeof import('../../../src/memory/turns/stop.ts')>(
  '../../../src/memory/turns/stop.ts');
const actualChat = await vi.importActual<typeof import('@opencrane/conversations-history-summary')>(
  '@opencrane/conversations-history-summary');
const simulatedStage = 'loaded';

let fixture: Awaited<ReturnType<typeof natsFixture>>;
let journey: ReturnType<typeof memoryJourney>;

/** Seed a turn with a saved fact and reset the read and delivery probes. */
async function prepare()
{
  const stopInvalidatedMemorySpy = vi.mocked(stopInvalidatedMemory);
  stopInvalidatedMemorySpy.mockReset();
  const readChatFactsSpy = vi.mocked(readChatFacts);
  readChatFactsSpy.mockReset();
  fixture = await natsFixture();
  journey = memoryJourney(fixture.store, 'test');
  await journey.start();
}

/** Restore real event readers and close the disposable event store. */
async function close()
{
  vi.restoreAllMocks();
  await fixture?.close();
}
beforeEach(prepare);
afterEach(close);

/** Verify withdrawal and reconnect from recorded events without opening a process. */
async function stopsAndReconnects(kind: typeof changes[number])
{
  const spawn = vi.mocked(childProcess.spawn);
  const execute = vi.mocked(childProcess.execFile);
  spawn.mockClear();
  execute.mockClear();
  await journey.stopReconnect(kind);
  const spawnCheck = expect(spawn);
  spawnCheck.not.toHaveBeenCalled();
  const executeCheck = expect(execute);
  executeCheck.not.toHaveBeenCalled();
}
it.each(changes)(
  'checks saved %s withdrawal, reconnect and cold refusal without opening a process',
  stopsAndReconnects);

/** Simulate missing a required Stop or delivering a Stop to the wrong turn. */
const missingStop = 'ignored';
const spuriousStop = 'sent';
const badResults = [
  ['missing initial Stop', 1, missingStop], ['unsaved event', 2, spuriousStop],
  ['altered event', 3, spuriousStop], ['foreign event silo', 4, spuriousStop],
  ['foreign connection silo', 5, spuriousStop], ['conversation', 6, spuriousStop],
  ['turn', 7, spuriousStop], ['requester', 8, spuriousStop], ['assistant', 9, spuriousStop],
  ['computer', 10, spuriousStop], ['computer generation', 11, spuriousStop],
  ['thread', 12, spuriousStop], ['input generation', 13, spuriousStop],
  ['missing connection', 14, spuriousStop], ['closed connection', 15, spuriousStop],
  ['replacement turn after reconnect', 16, spuriousStop], ['unrelated context', 17, spuriousStop],
  ['missing reconnected Stop', 18, missingStop], ['failed send', 19, spuriousStop],
  ['missing retry Stop', 20, missingStop],
] as const;

/** Return an incorrect Stop outcome on one specific attempt. */
async function refusesBadResult(_name: string, call: number,
  result: StopResult)
{
  const original = stopInvalidatedMemory;
  const implementation = actualStop.stopInvalidatedMemory;
  let calls = 0;

  /** Keep the real Stop response on every other attempt. */
  async function changed(...args: Parameters<typeof original>)
  {
    calls += 1;
    if (calls === call) {
      return result;
    }
    return implementation(...args);
  }
  const originalSpy = vi.mocked(original);
  originalSpy.mockImplementation(changed);
  const replay = expect(journey.stopReconnect(removal));
  await replay.rejects.toThrow(AssertionError);
  const callsCheck = expect(calls);
  callsCheck.toBe(call);
}
it.each(badResults)('refuses a bad observation for %s', refusesBadResult);

/** Simulate a successful Stop with an invalid frame on the active connection. */
async function refusesWrongFrame()
{
  const implementation = actualStop.stopInvalidatedMemory;

  /** Use the real delivery operation with a deliberately broken sender. */
  async function changed(...args: Parameters<typeof stopInvalidatedMemory>)
  {
    const [options, event] = args;

    /** Replace the sender only when a matching connection is active. */
    function current(binding: Parameters<typeof options.current>[0])
    {
      const active = options.current(binding);
      if (!active) {
        return active;
      }
      const socket = active.socket;

      /** Send a valid JSON object missing the required Stop fields. */
      function send()
      {
        socket.send('{}');
      }
      return { ...active, socket: { ...active.socket, send } };
    }
    const changedOptions = { ...options, current };
    return implementation(changedOptions, event);
  }
  const stopInvalidatedMemorySpy = vi.mocked(stopInvalidatedMemory);
  stopInvalidatedMemorySpy.mockImplementation(changed);
  const replay = expect(journey.stopReconnect(correction));
  await replay.rejects.toThrow(AssertionError);
}
it('refuses a sent result with the wrong Stop frame', refusesWrongFrame);

/** Detect an unexpected frame even when the operation appears to succeed. */
async function refusesUnexpectedSend()
{
  const implementation = actualStop.stopInvalidatedMemory;
  let calls = 0;

  /** Send a frame after the second call reports it ignored an invalid event. */
  async function changed(...args: Parameters<typeof stopInvalidatedMemory>)
  {
    calls += 1;
    const result = await implementation(...args);
    if (calls === 2) {
      const connection = args[0].current(journey.prepared);
      connection?.socket.send('{}');
    }
    return result;
  }
  const stopInvalidatedMemorySpy = vi.mocked(stopInvalidatedMemory);
  stopInvalidatedMemorySpy.mockImplementation(changed);
  const replay = expect(journey.stopReconnect(removal));
  await replay.rejects.toThrow(AssertionError);
}
it('refuses an ignored result that still sends a frame', refusesUnexpectedSend);

/** Change one field during replay and ensure the saved result no longer agrees. */
async function refusesColdChange(field: typeof Field[keyof typeof Field])
{
  const implementation = actualChat.readChatFacts;

  /** Alter only the replayed context for the original conversation. */
  async function changed(...args: Parameters<typeof readChatFacts>)
  {
    const facts = await implementation(...args);
    if (!('head' in args[0]) && args[2] === conversationId && facts.memoryContext) {
      const context = { ...facts.memoryContext };
      if (field === Field.Stage) {
        context.status = simulatedStage;
      }
      if (field === Field.Execution) {
        Reflect.set(context, 'executionAvailable', true);
      }
      if (field === Field.References) {
        context.references = [];
      }
      return { ...facts, memoryContext: context };
    }
    return facts;
  }
  const readChatFactsSpy = vi.mocked(readChatFacts);
  readChatFactsSpy.mockImplementation(changed);
  const replay = expect(journey.stopReconnect(removal));
  await replay.rejects.toThrow(AssertionError);
}
it.each([Field.Stage, Field.Execution, Field.References] as const)(
  'refuses a cold read with changed %s', refusesColdChange);

/** Keep the original turn intact while corrupting a different context. */
async function refusesOtherContextChange(which: typeof Target[keyof typeof Target])
{

  /** Drop references on a different turn without changing the original one. */
  async function changed(...args: Parameters<typeof readChatFacts>)
  {
    const facts = await actualChat.readChatFacts(...args);
    const otherContext = args[2] !== conversationId;
    const replacement = args[2] === conversationId && args[3] !== withdrawnTurn;
    const selected = which === Target.Other ? otherContext : replacement;
    if (!('head' in args[0]) && selected && facts.memoryContext) {
      return { ...facts, memoryContext: { ...facts.memoryContext, references: [] } };
    }
    return facts;
  }
  const readChatFactsSpy = vi.mocked(readChatFacts);
  readChatFactsSpy.mockImplementation(changed);
  const replay = expect(journey.stopReconnect(correction));
  await replay.rejects.toThrow(AssertionError);
}
it.each([Target.Other, Target.Replacement] as const)(
  'refuses changed cold state for the %s context', refusesOtherContextChange);
