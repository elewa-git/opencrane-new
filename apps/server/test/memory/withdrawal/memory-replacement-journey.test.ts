/** @file Check replay of a replacement turn and clearance of the previous private reply. */

import { dirname } from 'node:path';
import { AssertionError } from 'node:assert';
import * as childProcess from 'node:child_process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import type { MemoryIdentity } from '@opencrane/events-memory-records';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { readChatFacts } from '@opencrane/conversations-history-summary';

import { memoryJourney } from '../../../../../scripts/private-memory-qualification/memory-journey.ts';
import { privateOutput, subscribePrivateOutput } from '../../../src/chat/live/private-output.ts';
import { ActorId } from '../../conversations/examples.ts';
import {
  changes, conversationId, correction, Field, removal, Target, withdrawnTurn,
} from './examples.ts';

vi.mock('node:child_process', { spy: true });
vi.mock('@opencrane/conversations-history-summary', { spy: true });
vi.mock('../../../src/chat/live/private-output.ts', { spy: true });
const actualChat = await vi.importActual<typeof import('@opencrane/conversations-history-summary')>(
  '@opencrane/conversations-history-summary');
const actualOutput = await vi.importActual<typeof import('../../../src/chat/live/private-output.ts')>(
  '../../../src/chat/live/private-output.ts');
const simulatedStage = 'ended';

let fixture: Awaited<ReturnType<typeof natsFixture>>;
let journey: ReturnType<typeof memoryJourney>;

/** Seed a turn with a saved fact and reset the read and delivery probes. */
async function prepare()
{
  const readChatFactsSpy = vi.mocked(readChatFacts);
  readChatFactsSpy.mockReset();
  const privateOutputSpy = vi.mocked(privateOutput);
  privateOutputSpy.mockReset();
  const subscribePrivateOutputSpy = vi.mocked(subscribePrivateOutput);
  subscribePrivateOutputSpy.mockReset();
  fixture = await natsFixture();
  const fixtureSettings = fixture.env();
  const fixtureDirectory = dirname(fixtureSettings.NATS_CA_FILE);
  const keys = memoryKeys(fixtureDirectory);

  /** Encrypt the example fact using only this test’s keys. */
  function encode(identity: MemoryIdentity)
  {
    keys.provision(identity);
    return keys.encrypt(identity, 'Fixture memory');
  }
  journey = memoryJourney(fixture.store, 'test', conversationId, ActorId.Alice, 'cause', encode);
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

/** Verify the replacement without starting a process or making a network request. */
async function replacesAndReloads(kind: typeof changes[number])
{
  const spawnSpy = vi.mocked(childProcess.spawn);
  const executeSpy = vi.mocked(childProcess.execFile);
  spawnSpy.mockClear();
  executeSpy.mockClear();
  const fetch = vi.spyOn(globalThis, 'fetch');
  await journey.replacementReload(kind);
  const spawnSpyCheck = expect(spawnSpy);
  spawnSpyCheck.not.toHaveBeenCalled();
  const executeSpyCheck = expect(executeSpy);
  executeSpyCheck.not.toHaveBeenCalled();
  const fetchCheck = expect(fetch);
  fetchCheck.not.toHaveBeenCalled();
}
it.each(changes)(
  'checks recorded replacement and cold reads after %s without starting work', replacesAndReloads);

/** Change one field during replay and ensure the saved result no longer agrees. */
async function refusesColdChange(field: typeof Field[keyof typeof Field],
  target: typeof Target[keyof typeof Target])
{

  /** Change the selected saved turn only when the journey reads it from a fresh store. */
  async function changed(...args: Parameters<typeof readChatFacts>)
  {
    const facts = await actualChat.readChatFacts(...args);
    let selected = args[2] === conversationId && args[3] === withdrawnTurn;
    if (target === Target.Other) {
      selected = args[2] !== conversationId;
    } else if (target === Target.Replacement) {
      selected = args[2] === conversationId && args[3] !== withdrawnTurn;
    }
    if (!('head' in args[0]) && selected && facts.memoryContext) {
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
      if (field === Field.Input) {
        Reflect.set(context, 'privateInput', 'fixture');
      }
      return { ...facts, memoryContext: context };
    }
    return facts;
  }
  const readChatFactsSpy = vi.mocked(readChatFacts);
  readChatFactsSpy.mockImplementation(changed);
  const replay = expect(journey.replacementReload(removal));
  await replay.rejects.toThrow(AssertionError);
}
const coldChanges = [
  [Field.Stage, Target.Original], [Field.Execution, Target.Original],
  [Field.References, Target.Original], [Field.Input, Target.Original],
  [Field.References, Target.Other], [Field.Stage, Target.Replacement],
] as const;
it.each(coldChanges)('refuses wrong cold %s state for %s', refusesColdChange);

/** Verify the check catches a private reply left in memory after disconnect. */
async function refusesRetainedBytes()
{
  const reference: Buffer = Buffer.alloc(0);
  const fill = Reflect.get(reference, 'fill');

  /** Leave bytes untouched only when the server asks to erase a private reply. */
  function retain(this: Buffer, ...args: Parameters<typeof fill>)
  {
    if (args[0] === 0)
      return this;
    return Reflect.apply(fill, this, args);
  }
  /** Check the prototype owns the real Buffer method before changing it for this test. */
  function hasOriginalFill(value: object | null): value is Pick<Buffer, 'fill'>
  {
    return value !== null && 'fill' in value && value.fill === fill;
  }
  const prototype = Reflect.getPrototypeOf(reference);
  if (!hasOriginalFill(prototype))
    throw new Error('Missing buffer fill');
  const fillSpy = vi.spyOn(prototype, 'fill');
  fillSpy.mockImplementation(retain);
  const replay = expect(journey.replacementReload(removal));
  await replay.rejects.toThrow(AssertionError);
}
it('refuses a pending private reply whose bytes survive connection loss', refusesRetainedBytes);

/** Detect an unexpected frame even when the operation appears to succeed. */
async function refusesUnexpectedSend()
{

  /** Send an unexpected frame as soon as a new private subscriber appears. */
  function changed(...args: Parameters<typeof subscribePrivateOutput>)
  {
    actualOutput.subscribePrivateOutput(...args);
    args[0].socket.send('{}');
  }
  const subscribePrivateOutputSpy = vi.mocked(subscribePrivateOutput);
  subscribePrivateOutputSpy.mockImplementation(changed);
  const replay = expect(journey.replacementReload(correction));
  await replay.rejects.toThrow(AssertionError);
}
it('refuses a frame sent to a fresh subscriber', refusesUnexpectedSend);

/** Inject a frame after the selected release and verify the check catches it. */
async function refusesLateSend(call: number)
{
  let releases = 0;

  /** Wrap the private output so the chosen release also writes to the socket. */
  function changed(...args: Parameters<typeof privateOutput>)
  {
    const output = actualOutput.privateOutput(...args);

    /** Send a late frame only at the requested release point. */
    async function release(...parameters: Parameters<typeof output.release>)
    {
      await output.release(...parameters);
      releases += 1;
      if (releases === call) {
        args[2].send('{}');
      }
    }
    return { ...output, release };
  }
  const privateOutputSpy = vi.mocked(privateOutput);
  privateOutputSpy.mockImplementation(changed);
  const replay = expect(journey.replacementReload(correction));
  await replay.rejects.toThrow(AssertionError);
  const releasesCheck = expect(releases);
  releasesCheck.toBe(call);
}
it.each([1, 2, 3, 4])('refuses an unexpected send at release %s', refusesLateSend);
