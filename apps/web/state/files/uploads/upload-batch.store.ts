/** @file Keep selected uploads in order and wait for delivery before a message can include them. */

import { computed, signal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol';
import type { sendUpload } from './upload';
import type { UploadReceipt } from '../../conversations/chat-state';

export interface PendingUpload {
  file: File;
  key: string;
  conversation: string;
}

export interface UploadFailure extends PendingUpload {
  error: string;
}

export interface UploadChip extends Partial<UploadReceipt> {
  key: string;
  name: string;
  progress: number;
  state: 'queued' | 'uploading' | 'scanning' | 'preparing' | 'ready' | 'failed';
  error?: string;
}

/** Track one composer’s selected files and the receipts waiting for delivery. */
export class UploadBatch {
  /** Show the file currently being uploaded. */
  readonly name = signal('');
  /** Report how many per cent of the file the browser has transferred. */
  readonly progress = signal(0);
  /** Show the current transfer failure until a new attempt starts. */
  readonly error = signal('');
  /** Block another transfer while the selected file is in progress. */
  readonly uploading = signal(false);
  /** Keep Send disabled while moving between files in one selection. */
  readonly batchRunning = signal(false);
  /** Track the most recent receipt while the conversation catches up. */
  readonly pendingDelivery = signal('');
  /** Abort an active upload when its file is removed. */
  transfer: ReturnType<typeof sendUpload> | undefined;
  /** Keep each failed selection with the reference needed to retry it. */
  readonly failures = signal<UploadFailure[]>([]);
  private readonly selectedChips = signal<UploadChip[]>([]);
  private readonly saved = new Map<string, UploadChip[]>();
  /** Show each selected file with its current delivery status. */
  readonly chips = computed(this.deliveryChips.bind(this));
  private readonly rows: () => ChatRow[];
  /** Keep removed attachments out of the draft even after delivery. */
  readonly hiddenIds = signal<string[]>([]);
  /** Retain the selected bytes and request key until the attempt finishes. */
  pending: PendingUpload | undefined;
  private readonly upload: (file?: File, key?: string) => Promise<void>;
  private readonly revision: () => number;

  /** Use the current chat and its history to decide which files can still be sent. */
  constructor(
    upload: (file?: File, key?: string) => Promise<void>,
    revision: () => number,
    rows: () => ChatRow[],
  ) {
    this.upload = upload;
    this.revision = revision;
    this.rows = rows;
  }

  /** Queue files in order and stop when the person changes chats. */
  async send(files: File[]): Promise<void> {
    const revision = this.revision();
    const queued: { file: File; key: string }[] = [];
    for (const file of files) {
      const key = crypto.randomUUID();
      const selected = { file, key };
      const chip: UploadChip = { key, name: file.name, progress: 0, state: 'queued' };
      queued.push(selected);
      this.updateChip(key, chip);
    }
    this.batchRunning.set(true);
    try {
      for (const selected of queued) {
        // Stop adding files if the person leaves this conversation.
        if (revision !== this.revision()) {
          return;
        }
        if (!this.hasChip(selected.key)) {
          continue;
        }
        await this.upload(selected.file, selected.key);
      }
    } finally {
      this.batchRunning.set(false);
    }
  }

  /** Retry the original file and key only when the batch is free. */
  async retry(failure: UploadFailure): Promise<void> {
    if (this.uploading() || this.batchRunning()) {
      return;
    }
    this.pending = failure;
    await this.upload();
  }

  /** Avoid retrying a file that is already queued or no longer failed. */
  retryKey(key: string, queued: boolean): Promise<void> {
    /** Match a selection by request key even when filenames repeat. */
    function hasKey(failure: UploadFailure): boolean {
      return failure.key === key;
    }
    const failure = this.failures().find(hasKey);
    if (!failure || queued) {
      return Promise.resolve();
    }
    return this.retry(failure);
  }

  /** Restore a retry or start a new transfer and clear its previous error. */
  start(file: File | undefined, conversation: string, key?: string): PendingUpload | undefined {
    if (file) {
      this.pending = { file, key: key ?? crypto.randomUUID(), conversation };
    }
    const pending = this.pending;
    if (!pending) {
      return undefined;
    }
    /** Keep failures that belong to other selected files. */
    function hasAnotherKey(failure: UploadFailure): boolean {
      return failure.key !== pending?.key;
    }
    const remaining = this.failures().filter(hasAnotherKey);
    this.failures.set(remaining);
    this.name.set(pending.file.name);
    this.progress.set(0);
    this.error.set('');
    this.uploading.set(true);
    const chip: UploadChip = {
      key: pending.key,
      name: pending.file.name,
      progress: 0,
      state: 'uploading',
    };
    this.updateChip(pending.key, chip);
    return pending;
  }

  /** Retain the file and key for retry unless the person already removed it. */
  failed(pending: PendingUpload, error: string): void {
    if (!this.hasChip(pending.key)) {
      return;
    }
    const failure = { ...pending, error };
    this.failures.set([...this.failures(), failure]);
    this.error.set(error);
    const chip: UploadChip = {
      key: pending.key,
      name: pending.file.name,
      progress: this.progress(),
      state: 'failed',
      error,
    };
    this.updateChip(pending.key, chip);
  }

  /** Keep the scan warning with this file as delivery changes its readiness. */
  confirmed(fileId: string, scanWarning?: UploadReceipt['scanWarning']): void {
    const pending = this.pending;
    if (pending) {
      const chip: UploadChip = {
        key: pending.key,
        name: pending.file.name,
        fileId,
        scanWarning,
        progress: 100,
        state: 'preparing',
      };
      this.updateChip(pending.key, chip);
    }
    this.pendingDelivery.set(fileId);
    this.progress.set(100);
    this.pending = undefined;
  }

  /** Show scanning once the browser has finished sending the bytes. */
  reportProgress(percent: number): void {
    this.progress.set(percent);
    const pending = this.pending;
    if (!pending) {
      return;
    }
    const state = percent === 100 ? 'scanning' : 'uploading';
    const chip: UploadChip = {
      key: pending.key,
      name: pending.file.name,
      progress: percent,
      state,
    };
    this.updateChip(pending.key, chip);
  }

  /** Mark a file ready only when its delivery appears in this chat. */
  private deliveryChips(): UploadChip[] {
    const deliveredIds = new Set<string>();
    for (const row of this.rows()) {
      if (row.type === 'file.delivered' && typeof row.data['fileId'] === 'string') {
        deliveredIds.add(row.data['fileId']);
      }
    }
    /** Match the saved receipt to its delivery in either arrival order. */
    function applyDelivery(chip: UploadChip): UploadChip {
      if (chip.state === 'preparing' && chip.fileId && deliveredIds.has(chip.fileId)) {
        return { ...chip, state: 'ready' };
      }
      return chip;
    }
    return this.selectedChips().map(applyDelivery);
  }

  /** List selected files with a saved receipt, including those awaiting delivery. */
  confirmedIds(): string[] {
    const ids: string[] = [];
    for (const chip of this.chips()) {
      if (chip.fileId) {
        ids.push(chip.fileId);
      }
    }
    return ids;
  }

  /** Tell the composer when a saved file still needs to arrive. */
  awaitingDelivery(): boolean {
    /** Identify a file that has a receipt but no delivery yet. */
    function isPreparing(chip: UploadChip): boolean {
      return chip.state === 'preparing';
    }
    return this.chips().some(isPreparing);
  }

  /** Include only delivered files in the next message. */
  readyIds(): string[] {
    const ids: string[] = [];
    for (const chip of this.chips()) {
      if (chip.state === 'ready' && chip.fileId) {
        ids.push(chip.fileId);
      }
    }
    return ids;
  }

  /** Tell the composer when a file is still waiting to start. */
  hasQueued(): boolean {
    /** Identify a file that has not started uploading. */
    function isQueued(chip: UploadChip): boolean {
      return chip.state === 'queued';
    }
    return this.chips().some(isQueued);
  }

  /** Hide the selected file and interrupt its transfer if still active. */
  remove(key: string): void {
    /** Match a selection by request key even when filenames repeat. */
    function hasKey(chip: UploadChip): boolean {
      return chip.key === key;
    }
    const removed = this.chips().find(hasKey);
    const fileId = removed?.fileId;
    if (fileId) {
      const hiddenFileId = fileId;
      /** Remember a removed receipt so the composer can keep it hidden. */
      function includeHiddenFile(ids: string[]): string[] {
        return [...ids, hiddenFileId];
      }
      this.hiddenIds.update(includeHiddenFile);
    }
    /** Leave other selections in their original order. */
    function keepChip(chip: UploadChip): boolean {
      return chip.key !== key;
    }
    /** Preserve retries for other files. */
    function keepFailure(failure: UploadFailure): boolean {
      return failure.key !== key;
    }
    /** Drop the selected file from the visible batch. */
    function removeChip(chips: UploadChip[]): UploadChip[] {
      return chips.filter(keepChip);
    }
    /** Remove the matching retry together with its file. */
    function removeFailure(failures: UploadFailure[]): UploadFailure[] {
      return failures.filter(keepFailure);
    }
    this.selectedChips.update(removeChip);
    this.failures.update(removeFailure);
    if (this.pending?.key === key) {
      this.transfer?.abort();
      this.pending = undefined;
    }
  }

  /** Clear selection and failure messages once the chat accepts the files. */
  sent(): void {
    this.selectedChips.set([]);
    this.failures.set([]);
    this.pendingDelivery.set('');
    this.name.set('');
    this.error.set('');
  }

  /** Add or update a file without reordering the other selections. */
  private updateChip(key: string, next: UploadChip): void {
    const current = this.selectedChips();
    /** Match a selection by request key even when filenames repeat. */
    function hasKey(chip: UploadChip): boolean {
      return chip.key === key;
    }
    if (current.some(hasKey)) {
      /** Change only the entry for this request. */
      function replaceChip(chip: UploadChip): UploadChip {
        if (hasKey(chip)) {
          return next;
        }
        return chip;
      }
      const updated = current.map(replaceChip);
      this.selectedChips.set(updated);
      return;
    }
    this.selectedChips.set([...current, next]);
  }

  /** Ignore late results for files the person removed. */
  hasChip(key: string): boolean {
    /** Match a selection by request key even when filenames repeat. */
    function hasKey(chip: UploadChip): boolean {
      return chip.key === key;
    }
    return this.chips().some(hasKey);
  }

  /**
   * Preserve receipts across a chat switch so the destination history can establish delivery
   * again.
   */
  open(previous: string, next: string): void {
    // Keep only upload receipts. Discard local files and derive readiness again
    // from the selected conversation's delivery events when its history returns.
    const receipts: UploadChip[] = [];
    for (const chip of this.selectedChips()) {
      if (chip.fileId) receipts.push(chip);
    }
    if (previous && receipts.length) this.saved.set(previous, receipts);
    this.reset();
    this.selectedChips.set(this.saved.get(next) ?? []);
    this.saved.delete(next);
  }

  /** Remove upload state for every conversation when the member leaves or loses access. */
  clear(): void {
    this.saved.clear();
    this.reset();
  }

  /** Cancel the active transfer and clear its progress and errors before another batch starts. */
  private reset(): void {
    this.transfer?.abort();
    this.transfer = undefined;
    this.pending = undefined;
    this.failures.set([]);
    this.selectedChips.set([]);
    this.hiddenIds.set([]);
    this.pendingDelivery.set('');
    this.name.set('');
    this.error.set('');
    this.progress.set(0);
    this.uploading.set(false);
    this.batchRunning.set(false);
  }
}
