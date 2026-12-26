/** @file Check assistant file limits, interrupted publications and replay of private turn reports. */

import assert from 'node:assert/strict';
import { buffer } from 'node:stream/consumers';
import { expect, it, vi } from 'vitest';

import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { event } from '@opencrane/event-store/testing';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { agentFileChangedDataSchema } from '@opencrane/events-files/changes';
import { fileUploadedDataSchema } from '@opencrane/events-files';

import { recordReport, recordReports } from '../../../src/chat/reports/reports.ts';
import { ActorId, Execution, SharedEvent } from '../../conversations/examples.ts';
import {
  assistantArtifact, completionReport, isCard, isUpload, publicationCard,
  publicationTimeoutMs, unavailableDesktop, unavailablePath,
} from '../../support/uploads/assistant-publication.ts';
import { uploadServices } from '../../support/uploads/upload-services.ts';
import { viewFixture } from '../../support/viewing/view-fixture.ts';

// Two of these files exceed the combined allowance for a single turn.
const largeFileBytes = 12 * 1024 * 1024;
const tooLarge = 'too_large';
const created = 'created';
const contextPrepared = 'prepared';
const contextLoaded = 'loaded';
const noFailure = 'none';
const initialDelivery = 'initial';
const privateExitReport = 'agent.private_exited';
const personalNote = 'A personal Memory note';

/** Distinguish a gap after interruption from an attempt to alter an accepted report. */
const Refusal = {
  /** The previous report has yet to finish publication. */
  Gap: 'Report sequence gap',
  /** A different report used a sequence that was already saved. */
  Reused: 'Report sequence reused',
  /** The Computer changed the files it offered before publication finished. */
  Changed: 'Artifact publication set changed',
  /** The proposed files no longer match the completed report. */
  Refused: 'Artifact report refused',
} as const;

/** Start the conversation and provide file bytes without a live desktop. */
async function publicationFixture(bytes: Buffer)
{
  const fixture = await viewFixture(unavailableDesktop);
  const services = await uploadServices();
  const options = { silo: 'test', store: fixture.nats.store, db: fixture.db,
    feed: fixture.feed, binding: fixture.binding, ...services };

  /** Simulate the bytes returned by the Computer for this turn. */
  function readArtifact()
  {
    return Promise.resolve(bytes);
  }
  const context = { silo: 'test', computerId: 'desktop', assistantId: 'assistant',
    files: options, readArtifact };

  const person = { silo: 'test', memberId: ActorId.Alice };
  const message = { id: 'request', conversationId: 'chat', text: 'Create reports' };
  await chatCommand(options.store, person, message);
  const artifact = assistantArtifact(bytes);
  const report = completionReport(artifact);

  /** Bind every report to the same Computer and chat session. */
  function record<Frame extends ComputerFrame>(value: Frame)
  {
    return recordReport(options.store, context, value);
  }

  /** Release inspection and storage before closing the conversation fixture. */
  async function close()
  {
    await services.close();
    await fixture.close();
  }
  return { store: options.store, report, artifact, record, close,
    seed: fixture.nats.seed.bind(fixture.nats), connection: fixture.nats.connection,
    objects: services.objects };
}

/** Carry the first file’s byte usage over a failed refusal and two retries. */
async function keepsAllowanceAfterPartialPublication()
{
  const bytes = Buffer.alloc(largeFileBytes, 'a');
  const fixture = await publicationFixture(bytes);
  try {
    const second = { ...fixture.artifact, id: 'b'.repeat(64), name: 'second.txt' };
    const report = { ...fixture.report, artifacts: [fixture.artifact, second] };
    const append = fixture.store.append.bind(fixture.store);

    /** Break the first attempt to record the refusal after one file has been stored. */
    async function interruptRefusal(command: Parameters<typeof append>[0])
    {
      const card = publicationCard(command);
      if (card?.reason === tooLarge)
        throw new Error('Interrupted refusal');
      return append(command);
    }
    const appends = vi.spyOn(fixture.store, 'append');
    appends.mockImplementation(interruptRefusal);
    await assert.rejects(fixture.record(report), /Interrupted refusal/u);
    appends.mockRestore();
    await fixture.record(report);
    await fixture.record(report);
    const rows = await chatHistory(fixture.store, 'test', 'chat');
    const uploads = rows.filter(isUpload);
    assert.equal(uploads.length, 1);
    const cards = rows.filter(isCard);
    assert.equal(cards.length, 2);
    const rejection = agentFileChangedDataSchema.parse(cards[1]?.event.data);
    assert.equal(rejection.reason, tooLarge);
    assert.equal(rejection.path, unavailablePath);
  } finally {
    vi.restoreAllMocks();
    await fixture.close();
  }
}

it('keeps the turn byte allowance after a partial publication and exact retries',
  keepsAllowanceAfterPartialPublication, publicationTimeoutMs);

/** Refuse changes to the file set before and after publication completes. */
async function refusesChangedPublication(interrupted: boolean)
{
  const fixture = await publicationFixture(Buffer.from('A report'));
  try {
    if (interrupted) {
      const append = fixture.store.append.bind(fixture.store);

      /** Leave a pending card in the journal for an exact retry. */
      async function interruptCard(command: Parameters<typeof append>[0])
      {
        if (publicationCard(command))
          throw new Error('Interrupted card');
        return append(command);
      }
      const appends = vi.spyOn(fixture.store, 'append');
      appends.mockImplementation(interruptCard);
      await assert.rejects(fixture.record(fixture.report), /Interrupted card/u);
      appends.mockRestore();
    } else {
      assert.equal(await fixture.record(fixture.report), 'recorded');
    }
    const changedName = { ...fixture.artifact, name: 'renamed.txt' };
    const changedDigest = { ...fixture.artifact, sha256: 'c'.repeat(64) };
    const additional = { ...fixture.artifact, id: 'b'.repeat(64), name: 'additional.txt' };
    const changedSets = [[changedName], [changedDigest], [additional],
      [fixture.artifact, additional]];
    for (const artifacts of changedSets) {
      const changed = { ...fixture.report, sequence: 2, previousSequence: 1, artifacts };
      const changedReason = interrupted ? Refusal.Gap : Refusal.Refused;
      const reusedReason = interrupted ? Refusal.Changed : Refusal.Reused;
      const changedResult = expect(fixture.record(changed));
      await changedResult.rejects.toThrow(changedReason);
      const reusedSequence = { ...fixture.report, artifacts };
      const reusedResult = expect(fixture.record(reusedSequence));
      await reusedResult.rejects.toThrow(reusedReason);
    }
    await fixture.record(fixture.report);
    assert.equal(await fixture.record(fixture.report), 'duplicate');
    const rows = await chatHistory(fixture.store, 'test', 'chat');
    const uploads = rows.filter(isUpload);
    assert.equal(uploads.length, 1);
    const cards = rows.filter(isCard);
    assert.equal(cards.length, 1);
  } finally {
    vi.restoreAllMocks();
    await fixture.close();
  }
}

it.each([false, true])(
  'refuses changed and additional publication sets while keeping exact retries (interrupted: %s)',
  refusesChangedPublication, publicationTimeoutMs);

/** Recover a private reply, command and file after reopening the event store. */
async function savesPersonalMemoryReports()
{
  const fixture = await publicationFixture(Buffer.from(personalNote));
  try {
    const prepared = { conversationId: 'chat', turnId: 'request', requesterId: ActorId.Alice,
      assistantId: 'assistant', computerId: 'desktop', generation: 1, threadId: 'thread',
      inputGeneration: 'context', projectionGeneration: 'projection', action: contextPrepared,
      delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
      byteCount: 0, hasOmissions: false, reason: noFailure };
    const loaded = { ...prepared, action: contextLoaded, delivery: initialDelivery, byteCount: 16 };
    const preparedEvent = {
      ...event('memory-prepared', 'conversation-chat', 'agent.memory_context_recorded'),
      source: 'opencrane-server', data: prepared };
    const loadedEvent = { ...preparedEvent, id: 'memory-loaded', commandId: 'memory-loaded',
      data: loaded };
    await fixture.seed([preparedEvent, loadedEvent]);
    const common = { conversationId: 'chat', turnId: 'request', assistantId: 'assistant',
      requesterId: ActorId.Alice, executionMode: Execution.Restricted };
    const first = { ...common, type: SharedEvent.MessageDelta, messageId: 'reply',
      sequence: 1, previousSequence: 0, text: 'Aster remembers ' };
    const second = { ...first, sequence: 2, previousSequence: 1, text: 'Juniper-742.' };
    const values = [first, second];
    const context = { silo: 'test', computerId: 'desktop', assistantId: 'assistant' };
    assert.equal(await recordReports(fixture.store, context, values), 'recorded');
    const command = { ...common, type: SharedEvent.CommandRan, sequence: 3, previousSequence: 2,
      commandDigest: 'b'.repeat(64), exitCode: 0 };
    assert.equal(await fixture.record(command), 'recorded');
    const reply = { ...common, type: SharedEvent.MessageCompleted, messageId: 'reply',
      sequence: 4, previousSequence: 3, text: 'Aster remembers Juniper-742.' };
    assert.equal(await fixture.record(reply), 'recorded');
    const completed = { ...fixture.report, sequence: 5, previousSequence: 4 };
    assert.equal(await fixture.record(completed), 'recorded');
    assert.equal(await fixture.record(reply), 'duplicate');
    assert.equal(await fixture.record(completed), 'duplicate');
    const cold = await createEventStore(fixture.connection);
    const rows = await chatHistory(cold, 'test', 'chat');

    /** Find the final reply instead of its individual text fragments. */
    function isReply(row: typeof rows[number])
    {
      return row.event.type === SharedEvent.MessageCompleted;
    }

    /** Find the saved command for comparison with its original digest. */
    function isCommand(row: typeof rows[number])
    {
      return row.event.type === SharedEvent.CommandRan;
    }
    const replyRow = rows.find(isReply);
    const text = conversationUtteranceSchema.parse(replyRow?.event.data);
    assert.equal(text, reply.text);
    const commandRow = rows.find(isCommand);
    const commandData = expect(commandRow?.event.data);
    commandData.toMatchObject({ commandDigest: command.commandDigest, exitCode: 0 });
    const uploads = rows.filter(isUpload);
    assert.equal(uploads.length, 1);
    const upload = fileUploadedDataSchema.parse(uploads[0]?.event.data);
    assert.equal(upload.name, 'report.txt');
    assert.equal(upload.turnId, 'request');
    const fileStream = await fixture.objects.getObject('files', upload.objectKey);
    assert.deepEqual(await buffer(fileStream), Buffer.from(personalNote));
    const cards = rows.filter(isCard);
    assert.equal(cards.length, 1);
    const card = agentFileChangedDataSchema.parse(cards[0]?.event.data);
    assert.equal(card.changeType, created);
    const changed = { ...reply, text: 'Replacement reply' };
    const changedResult = expect(fixture.record(changed));
    await changedResult.rejects.toThrow(Refusal.Reused);
    const gap = { ...command, sequence: 7, previousSequence: 6 };
    const gapResult = expect(fixture.record(gap));
    await gapResult.rejects.toThrow(Refusal.Gap);
    const wrongAssistant = { ...reply, assistantId: 'other' };
    await assert.rejects(fixture.record(wrongAssistant), /Assistant mismatch/u);
    const privateExit = { ...reply, type: privateExitReport };
    await assert.rejects(fixture.record(privateExit), /Private exit report mismatch/u);
  } finally {
    await fixture.close();
  }
}

it('saves personal Memory replies, commands and shared files through cold replay',
  savesPersonalMemoryReports, publicationTimeoutMs);
