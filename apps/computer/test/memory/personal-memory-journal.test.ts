import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { reportJournal, wireReport } from '../../src/reports/report-journal.ts';

const contexts = [
  { name: 'personal', assistantKind: 'personal' as const, retained: true },
  { name: 'shared', assistantKind: 'personal' as const,
    sharingClass: 'shared_only' as const, retained: false },
  { name: 'team', assistantKind: 'team' as const, retained: false },
  { name: 'routine', assistantKind: 'personal' as const,
    messageId: 'input', rootId: 'root', senderAttemptId: 'attempt', retained: false },
  { name: 'legacy private', retained: false },
];

function keepsExpectedReply(context: typeof contexts[number]) {
  const directory = mkdtempSync(join(tmpdir(), 'personal-memory-journal-'));
  try {
    const driver = { journal: join(directory, 'reports') };
    const journal = reportJournal(driver);
    const input = { ...context, id: 'turn', conversationId: 'chat', assistantId: 'assistant',
      requesterId: 'alice', executionMode: 'restricted' as const };
    journal.append(input, 'agent.turn_started');
    const extra = { text: 'Aster remembers Juniper-742.', messageId: 'reply' };
    const report = journal.append(input, 'agent.message_completed', extra);
    const savedJournal = readFileSync(driver.journal, 'utf8');
    const savedReplyText = savedJournal.includes(extra.text);
    expect(savedReplyText).toBe(context.retained);
    journal.forgetText(report.sequence);
    const restored = reportJournal(driver);
    restored.load();
    if ('assistantKind' in context) {
      expect(restored.reports[0]).toHaveProperty('assistantKind', context.assistantKind);
    }
    const replayed = restored.reports.map(wireReport);
    for (const outgoing of replayed) {
      expect(outgoing).not.toHaveProperty('assistantKind');
    }
    const latest = replayed.at(-1)!;
    if (context.retained) {
      expect(latest).toMatchObject({ type: 'agent.message_completed', text: extra.text,
        sequence: 2, previousSequence: 1, requesterId: 'alice', messageId: 'reply' });
      expect(wireReport(report)).toMatchObject({ text: extra.text });
    } else {
      expect(latest.type).toBe('agent.output_lost');
      expect(latest).not.toHaveProperty('text');
      expect(wireReport(report).type).toBe('agent.output_lost');
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it.each(contexts)('keeps the existing storage boundary for $name Memory turns', keepsExpectedReply);

function refusesUnknownJournalKind() {
  const directory = mkdtempSync(join(tmpdir(), 'personal-memory-journal-'));
  try {
    const driver = { journal: join(directory, 'reports') };
    const saved = { sequence: 1, conversationId: 'chat', turnId: 'turn',
      assistantId: 'assistant', type: 'agent.turn_started', assistantKind: 'unknown',
      executionMode: 'restricted' };
    writeFileSync(driver.journal, `${JSON.stringify(saved)}\n`);
    const journal = reportJournal(driver);
    expect(journal.load).toThrow(/assistant kind/u);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it('refuses an unknown assistant kind when reading the journal', refusesUnknownJournalKind);

function clearsWithdrawnPersonalReply() {
  const directory = mkdtempSync(join(tmpdir(), 'withdrawn-personal-memory-'));
  try {
    const driver = { journal: join(directory, 'reports') };
    const journal = reportJournal(driver);
    const input = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
      requesterId: 'alice', assistantKind: 'personal' as const,
      executionMode: 'restricted' as const };
    journal.append(input, 'agent.turn_started');
    const extra = { text: 'withdrawn-personal-canary', messageId: 'reply' };
    const reply = journal.append(input, 'agent.message_completed', extra);
    journal.forgetTurnText('chat', 'turn');
    expect(wireReport(reply)).not.toHaveProperty('text');
    expect(readFileSync(driver.journal, 'utf8')).not.toContain(extra.text);
    const restored = reportJournal(driver);
    restored.load();
    const restoredReply = restored.reports.at(-1)!;
    expect(wireReport(restoredReply)).not.toHaveProperty('text');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it('clears withdrawn personal Memory replies from replay and disk', clearsWithdrawnPersonalReply);

function keepsWithdrawalUnconfirmedAfterDiskFailure() {
  const directory = mkdtempSync(join(tmpdir(), 'failed-memory-clearance-'));
  try {
    const driver = { journal: join(directory, 'reports') };
    const journal = reportJournal(driver);
    const input = { id: 'turn', conversationId: 'chat', assistantId: 'assistant',
      requesterId: 'alice', assistantKind: 'personal' as const,
      executionMode: 'restricted' as const };
    journal.append(input, 'agent.turn_started');
    const extra = { text: 'disk-failure-canary', messageId: 'reply' };
    const reply = journal.append(input, 'agent.message_completed', extra);
    const replacement = `${driver.journal}.clearing`;
    mkdirSync(replacement);
    function clear() {
      journal.forgetTurnText('chat', 'turn');
    }
    expect(clear).toThrow();
    expect(wireReport(reply)).toHaveProperty('text', extra.text);
    expect(readFileSync(driver.journal, 'utf8')).toContain(extra.text);
    rmSync(replacement, { recursive: true });
    clear();
    expect(wireReport(reply)).not.toHaveProperty('text');
    expect(readFileSync(driver.journal, 'utf8')).not.toContain(extra.text);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it('keeps failed disk clearance unconfirmed until removal succeeds',
  keepsWithdrawalUnconfirmedAfterDiskFailure);
