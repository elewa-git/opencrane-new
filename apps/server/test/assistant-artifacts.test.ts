import { buffer } from 'node:stream/consumers';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { assert, expect, it, vi } from 'vitest';
import { chatCommand, chatHistory } from '@opencrane/conversations/commands';
import { event } from '@opencrane/event-store/testing';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { fileUploadedDataSchema } from '@opencrane/events/file-events';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import type { ComputerFrame } from '@opencrane/conversations/computer-frame/types';
import { recordReports } from '../src/chat/reports.ts';
import { recordReport } from '../src/chat/reports.ts';
import { viewFixture } from './support/viewing/view-fixture.ts';
import { uploadServices } from './support/uploads/upload-services.ts';

function unavailableDesktop(): Promise<never> {
  return Promise.reject(new Error('Desktop unused'));
}

async function publicationFixture(bytes: Buffer) {
  const fixture = await viewFixture(unavailableDesktop);
  const services = await uploadServices();
  const options = { silo: 'test', store: fixture.nats.store, db: fixture.db,
    feed: fixture.feed, binding: fixture.binding, ...services };
  function readArtifact() { return Promise.resolve(bytes); }
  const context = { silo: 'test', computerId: 'desktop', assistantId: 'assistant',
    files: options, readArtifact };

  const person = { silo: 'test', memberId: 'alice' };
  const message = { id: 'request', conversationId: 'chat', text: 'Create reports' };
  await chatCommand(options.store, person, message);
  const digest = createHash('sha256');
  digest.update(bytes);
  const artifact = { id: 'a'.repeat(64), name: 'report.txt', size: bytes.length,
    sha256: digest.digest('hex') };
  const report = { sequence: 1, previousSequence: 0, conversationId: 'chat',
    turnId: 'request', assistantId: 'assistant', type: 'agent.turn_completed',
    artifacts: [artifact] };
  function record<Frame extends ComputerFrame>(value: Frame) {
    return recordReport(options.store, context, value);
  }
  async function close() {
    await services.close();
    await fixture.close();
  }
  return { store: options.store, report, artifact, record, close,
    seed: fixture.nats.seed.bind(fixture.nats), connection: fixture.nats.connection,
    objects: services.objects };
}

async function keepsAllowanceAfterPartialPublication() {
  const bytes = Buffer.alloc(12 * 1024 * 1024, 'a');
  const fixture = await publicationFixture(bytes);
  try {
    const second = { ...fixture.artifact, id: 'b'.repeat(64), name: 'second.txt' };
    const report = { ...fixture.report, artifacts: [fixture.artifact, second] };
    const append = fixture.store.append.bind(fixture.store);
    async function interruptRefusal(command: Parameters<typeof append>[0]) {
      const event = z.object({ type: z.string() }).parse(command.event);
      if (event.type === 'agent.file_changed') {
        const dataSchema = z.object({ reason: z.string().optional() });
        const { data } = z.object({ data: dataSchema }).parse(command.event);
        if (data.reason === 'too_large') throw new Error('Interrupted refusal');
      }
      return append(command);
    }
    const appends = vi.spyOn(fixture.store, 'append');
    appends.mockImplementation(interruptRefusal);
    await expect(fixture.record(report)).rejects.toThrow('Interrupted refusal');
    appends.mockRestore();
    await fixture.record(report);
    await fixture.record(report);
    const rows = await chatHistory(fixture.store, 'test', 'chat');
    function isUpload(row: typeof rows[number]) { return row.event.type === 'file.uploaded'; }
    function isCard(row: typeof rows[number]) { return row.event.type === 'agent.file_changed'; }
    expect(rows.filter(isUpload)).toHaveLength(1);
    const cards = rows.filter(isCard);
    expect(cards).toHaveLength(2);
    expect(cards[1]!.event.data).toMatchObject({ reason: 'too_large', path: 'unavailable' });
  } finally {
    vi.restoreAllMocks();
    await fixture.close();
  }
}
it('keeps the turn byte allowance after a partial publication and exact retries',
  keepsAllowanceAfterPartialPublication, 180_000);

async function refusesChangedPublication(interrupted: boolean) {
  const fixture = await publicationFixture(Buffer.from('A report'));
  try {
    if (interrupted) {
      const append = fixture.store.append.bind(fixture.store);
      async function interruptCard(command: Parameters<typeof append>[0]) {
        const event = z.object({ type: z.string() }).parse(command.event);
        if (event.type === 'agent.file_changed') throw new Error('Interrupted card');
        return append(command);
      }
      const appends = vi.spyOn(fixture.store, 'append');
      appends.mockImplementation(interruptCard);
      await expect(fixture.record(fixture.report)).rejects.toThrow('Interrupted card');
      appends.mockRestore();
    } else {
      expect(await fixture.record(fixture.report)).toBe('recorded');
    }
    const changedName = { ...fixture.artifact, name: 'renamed.txt' };
    const changedDigest = { ...fixture.artifact, sha256: 'c'.repeat(64) };
    const additional = { ...fixture.artifact, id: 'b'.repeat(64), name: 'additional.txt' };
    const changedSets = [[changedName], [changedDigest], [additional],
      [fixture.artifact, additional]];
    for (const artifacts of changedSets) {
      const changed = { ...fixture.report, sequence: 2, previousSequence: 1, artifacts };
      let changedReason = 'Artifact report refused';
      let reusedReason = 'Report sequence reused';
      if (interrupted) {
        changedReason = 'Report sequence gap';
        reusedReason = 'Artifact publication set changed';
      }
      await expect(fixture.record(changed)).rejects.toThrow(changedReason);
      const reusedSequence = { ...fixture.report, artifacts };
      await expect(fixture.record(reusedSequence)).rejects.toThrow(reusedReason);
    }
    await fixture.record(fixture.report);
    expect(await fixture.record(fixture.report)).toBe('duplicate');
    const rows = await chatHistory(fixture.store, 'test', 'chat');
    function isUpload(row: typeof rows[number]) { return row.event.type === 'file.uploaded'; }
    function isCard(row: typeof rows[number]) { return row.event.type === 'agent.file_changed'; }
    expect(rows.filter(isUpload)).toHaveLength(1);
    expect(rows.filter(isCard)).toHaveLength(1);
  } finally {
    vi.restoreAllMocks();
    await fixture.close();
  }
}
it.each([false, true])(
  'refuses changed and additional publication sets while keeping exact retries (interrupted: %s)',
  refusesChangedPublication, 180_000);

async function savesPersonalMemoryReports() {
  const fixture = await publicationFixture(Buffer.from('A personal Memory note'));
  try {
    const prepared = { conversationId: 'chat', turnId: 'request', requesterId: 'alice',
      assistantId: 'assistant', computerId: 'desktop', generation: 1, threadId: 'thread',
      inputGeneration: 'context', projectionGeneration: 'projection', action: 'prepared',
      delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
      byteCount: 0, hasOmissions: false, reason: 'none' };
    const loaded = { ...prepared, action: 'loaded', delivery: 'initial', byteCount: 16 };
    const preparedEvent = {
      ...event('memory-prepared', 'conversation-chat', 'agent.memory_context_recorded'),
      source: 'opencrane-server', data: prepared };
    const loadedEvent = { ...preparedEvent, id: 'memory-loaded', commandId: 'memory-loaded',
      data: loaded };
    await fixture.seed([preparedEvent, loadedEvent]);
    const common = { conversationId: 'chat', turnId: 'request', assistantId: 'assistant',
      requesterId: 'alice', executionMode: 'restricted' };
    const first = { ...common, type: 'agent.message_delta', messageId: 'reply',
      sequence: 1, previousSequence: 0, text: 'Aster remembers ' };
    const second = { ...first, sequence: 2, previousSequence: 1, text: 'Juniper-742.' };
    const values = [first, second];
    const context = { silo: 'test', computerId: 'desktop', assistantId: 'assistant' };
    expect(await recordReports(fixture.store, context, values)).toBe('recorded');
    const command = { ...common, type: 'agent.command_ran', sequence: 3, previousSequence: 2,
      commandDigest: 'b'.repeat(64), exitCode: 0 };
    expect(await fixture.record(command)).toBe('recorded');
    const reply = { ...common, type: 'agent.message_completed', messageId: 'reply',
      sequence: 4, previousSequence: 3, text: 'Aster remembers Juniper-742.' };
    expect(await fixture.record(reply)).toBe('recorded');
    const completed = { ...fixture.report, sequence: 5, previousSequence: 4 };
    expect(await fixture.record(completed)).toBe('recorded');
    expect(await fixture.record(reply)).toBe('duplicate');
    expect(await fixture.record(completed)).toBe('duplicate');
    const cold = await createEventStore(fixture.connection);
    const rows = await chatHistory(cold, 'test', 'chat');
    function isReply(row: typeof rows[number]) {
      return row.event.type === 'agent.message_completed';
    }
    function isCommand(row: typeof rows[number]) {
      return row.event.type === 'agent.command_ran';
    }
    function isFile(row: typeof rows[number]) {
      return row.event.type === 'file.uploaded';
    }
    function isFileCard(row: typeof rows[number]) {
      return row.event.type === 'agent.file_changed';
    }
    assert.strictEqual(conversationUtteranceSchema.parse(rows.find(isReply)!.event.data), reply.text);
    expect(rows.find(isCommand)!.event.data).toMatchObject({
      commandDigest: command.commandDigest, exitCode: 0 });
    expect(rows.filter(isFile)).toHaveLength(1);
    const upload = fileUploadedDataSchema.parse(rows.find(isFile)!.event.data);
    expect(upload).toMatchObject({ name: 'report.txt', turnId: 'request' });
    const fileStream = await fixture.objects.getObject('files', upload.objectKey);
    expect(await buffer(fileStream)).toEqual(Buffer.from('A personal Memory note'));
    expect(rows.filter(isFileCard)).toHaveLength(1);
    expect(rows.find(isFileCard)!.event.data).toMatchObject({ changeType: 'created' });
    const changed = { ...reply, text: 'Replacement reply' };
    await expect(fixture.record(changed)).rejects.toThrow('Report sequence reused');
    const gap = { ...command, sequence: 7, previousSequence: 6 };
    await expect(fixture.record(gap)).rejects.toThrow('Report sequence gap');
    const wrongAssistant = { ...reply, assistantId: 'other' };
    await expect(fixture.record(wrongAssistant)).rejects.toThrow('Assistant mismatch');
    const privateExit = { ...reply, type: 'agent.private_exited' };
    await expect(fixture.record(privateExit)).rejects.toThrow('Private exit report mismatch');
  } finally {
    await fixture.close();
  }
}
it('saves personal Memory replies, commands and shared files through cold replay',
  savesPersonalMemoryReports, 180_000);
