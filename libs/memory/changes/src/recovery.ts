/** @file Check an interrupted Memory command against saved events without repeating the write. */

import { rmSync } from 'node:fs';
import { opendir } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { commandReference, commandHistory } from '@opencrane/memory-command-recovery/command-history';
import { JournalStage } from '@opencrane/memory-command-recovery/command-history.types';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { memoryKeys } from '@opencrane/projections/memory-keys';

type JournalEntry = NonNullable<ReturnType<ReturnType<typeof commandJournal>['read']>>;

/** Wait until the original append deadline before checking whether a retry is safe. */
export function appendCanStillFinish(entry: JournalEntry)
{
  return entry.stage === JournalStage.AwaitingConfirmation && Date.now() <= entry.appendUntil;
}

/** A later scope event must rule out a delayed append before its key can be removed. */
export function definiteFailure(entry: JournalEntry, rows: StoredEvent[])
{
  if (entry.stage !== JournalStage.AwaitingConfirmation) {
    return true;
  }
  if (appendCanStillFinish(entry) || entry.expectedSequence === undefined) {
    return false;
  }
  const latestSequence = rows.at(-1)?.sequence ?? 0;
  return latestSequence > entry.expectedSequence;
}

/** Check saved events before deciding whether it is safe to remove an unfinished key. */
export async function reconcileCommand(options: MemoryOptions, reference: string) {
  const journal = commandJournal(options.keyDirectory!, reference);
  const factReservation = reference.startsWith('fact-');
  const entry = journal.read();
  if (!entry) {
    // Keep incomplete fact records when their owner cannot be checked under the fact lock.
    if (factReservation) return;
    /** Remove an unfinished file only while the command still lacks a journal entry. */
    function removeOrphan() {
      if (journal.read() === null) {
        rmSync(`${options.keyDirectory!}/command-${reference}.json-pending`, { force: true });
      }
      return Promise.resolve();
    }
    await options.db.lock!(`memory-command:${reference}`, removeOrphan, { timeoutMs: 100 });
    return;
  }
  if (entry.operation === 'forget' || entry.identity.silo !== options.silo) {
    return;
  }
  const expected = commandReference(options.silo, entry.identity.scopeId,
    entry.requester, entry.commandId, entry.principalKind);
  let expectedRecord = expected;
  if (factReservation && entry.operation === 'correct') {
    const factReference = commandReference(options.silo, entry.identity.scopeId,
      entry.requester, entry.identity.memoryId);
    expectedRecord = `fact-${factReference}`;
  }
  if (reference !== expectedRecord || (!entry.operation && entry.identity.memoryId !== reference)) {
    throw new Error('Invalid memory command record');
  }
  if (!factReservation && appendCanStillFinish(entry)) {
    return;
  }
  const lookup = {
    scopeId: entry.identity.scopeId,
    requester: entry.requester,
    commandId: entry.commandId,
    principalKind: entry.principalKind,
  };
  const state = await commandHistory(options, lookup, performance.now() + 1000);
  /** Check that the journal still describes this attempt before changing any key. */
  function finishRecovery() {
    const current = journal.read();
    // Ignore a read taken while another server was changing this command's record.
    if (current === null || JSON.stringify(current) !== JSON.stringify(entry)) {
      return Promise.resolve();
    }
    if (!state.original) {
      if (!definiteFailure(current, state.rows)) {
        return Promise.resolve();
      }
      if (current.operation === 'correct') {
        memoryKeys(options.keyDirectory!).discardUnpublished(current.identity);
        if (factReservation) {
          journal.remove();
        } else {
          const failure = { ...current, stage: JournalStage.Failed };
          journal.save(failure);
        }
        return Promise.resolve();
      }
      memoryKeys(options.keyDirectory!).delete(current.identity);
    }
    journal.remove();
    return Promise.resolve();
  }
  const { identity, operation } = entry;
  /** Keep recovery and new requests from changing the same command together. */
  async function lockRecovery() {
    if (operation === 'correct') {
      const { silo, scopeId, memoryId } = identity;
      return options.db.lock!(`memory-fact:${silo}:${scopeId}:${memoryId}`,
        finishRecovery, { timeoutMs: 100 });
    }
    return finishRecovery();
  }
  await options.db.lock!(`memory-command:${expected}`, lockRecovery, { timeoutMs: 100 });
}

const activeRecoveries = new Map<string, Promise<void>>();

/** Share one recovery scan across callers using the same private key directory. */
export async function reconcileCommands(options: MemoryOptions) {
  if (!options.keyDirectory || !options.db.lock) {
    return;
  }
  const keyDirectory = options.keyDirectory;
  const active = activeRecoveries.get(keyDirectory);
  if (active) {
    await active;
    return;
  }
  /** Allow a later recovery scan once this one has settled. */
  function finished() {
    activeRecoveries.delete(keyDirectory);
  }
  // Share the scan so startup and another caller cannot time out on each other's locks.
  const recovery = reconcileDirectory(options, keyDirectory).finally(finished);
  activeRecoveries.set(keyDirectory, recovery);
  await recovery;
}

/** Check each unfinished command and leave unreadable records for a later scan. */
async function reconcileDirectory(options: MemoryOptions, keyDirectory: string) {
  const directory = await opendir(keyDirectory);
  let processed = 0;
  for await (const file of directory) {
    const match = /^command-((?:fact-)?[a-f0-9]{64})\.json(?:-pending)?$/u.exec(file.name);
    if (!match) {
      continue;
    }
    const reference = match[1]!;
    try {
      await reconcileCommand(options, reference);
    } catch {
      // Keep the record for a later check. One damaged file or outage must not stop startup.
    }
    if (++processed % 16 === 0) {
      await setImmediate();
    }
  }
}
