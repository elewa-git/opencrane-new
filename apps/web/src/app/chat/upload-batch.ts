import { computed, signal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol';
import type { sendUpload } from './upload';
import type { UploadReceipt } from '../../../state/conversations/chat-state';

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

export class UploadBatch {
  readonly name = signal('');
  readonly progress = signal(0);
  readonly error = signal('');
  readonly uploading = signal(false);
  readonly batchRunning = signal(false);
  readonly pendingDelivery = signal('');
  transfer: ReturnType<typeof sendUpload> | undefined;
  readonly failures = signal<UploadFailure[]>([]);
  private readonly selectedChips = signal<UploadChip[]>([]);
  private readonly saved = new Map<string, UploadChip[]>();
  readonly chips = computed(this.deliveryChips.bind(this));
  private readonly rows: () => ChatRow[];
  readonly hiddenIds = signal<string[]>([]);
  pending: PendingUpload | undefined;
  private readonly upload: (file?: File, key?: string) => Promise<void>;
  private readonly revision: () => number;

  constructor(
    upload: (file?: File, key?: string) => Promise<void>,
    revision: () => number,
    rows: () => ChatRow[],
  ) {
    this.upload = upload;
    this.revision = revision;
    this.rows = rows;
  }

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

  async retry(failure: UploadFailure): Promise<void> {
    if (this.uploading() || this.batchRunning()) {
      return;
    }
    this.pending = failure;
    await this.upload();
  }

  retryKey(key: string, queued: boolean): Promise<void> {
    function hasKey(failure: UploadFailure): boolean {
      return failure.key === key;
    }
    const failure = this.failures().find(hasKey);
    if (!failure || queued) {
      return Promise.resolve();
    }
    return this.retry(failure);
  }

  start(file: File | undefined, conversation: string, key?: string): PendingUpload | undefined {
    if (file) {
      this.pending = { file, key: key ?? crypto.randomUUID(), conversation };
    }
    const pending = this.pending;
    if (!pending) {
      return undefined;
    }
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

  private deliveryChips(): UploadChip[] {
    const deliveredIds = new Set<string>();
    for (const row of this.rows()) {
      if (row.type === 'file.delivered' && typeof row.data['fileId'] === 'string') {
        deliveredIds.add(row.data['fileId']);
      }
    }
    function applyDelivery(chip: UploadChip): UploadChip {
      if (chip.state === 'preparing' && chip.fileId && deliveredIds.has(chip.fileId)) {
        return { ...chip, state: 'ready' };
      }
      return chip;
    }
    return this.selectedChips().map(applyDelivery);
  }

  confirmedIds(): string[] {
    const ids: string[] = [];
    for (const chip of this.chips()) {
      if (chip.fileId) {
        ids.push(chip.fileId);
      }
    }
    return ids;
  }

  awaitingDelivery(): boolean {
    function isPreparing(chip: UploadChip): boolean {
      return chip.state === 'preparing';
    }
    return this.chips().some(isPreparing);
  }

  readyIds(): string[] {
    const ids: string[] = [];
    for (const chip of this.chips()) {
      if (chip.state === 'ready' && chip.fileId) {
        ids.push(chip.fileId);
      }
    }
    return ids;
  }

  hasQueued(): boolean {
    function isQueued(chip: UploadChip): boolean {
      return chip.state === 'queued';
    }
    return this.chips().some(isQueued);
  }

  remove(key: string): void {
    function hasKey(chip: UploadChip): boolean {
      return chip.key === key;
    }
    const removed = this.chips().find(hasKey);
    const fileId = removed?.fileId;
    if (fileId) {
      const hiddenFileId = fileId;
      function includeHiddenFile(ids: string[]): string[] {
        return [...ids, hiddenFileId];
      }
      this.hiddenIds.update(includeHiddenFile);
    }
    function keepChip(chip: UploadChip): boolean {
      return chip.key !== key;
    }
    function keepFailure(failure: UploadFailure): boolean {
      return failure.key !== key;
    }
    function removeChip(chips: UploadChip[]): UploadChip[] {
      return chips.filter(keepChip);
    }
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

  sent(): void {
    this.selectedChips.set([]);
    this.failures.set([]);
    this.pendingDelivery.set('');
    this.name.set('');
    this.error.set('');
  }

  private updateChip(key: string, next: UploadChip): void {
    const current = this.selectedChips();
    function hasKey(chip: UploadChip): boolean {
      return chip.key === key;
    }
    if (current.some(hasKey)) {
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

  hasChip(key: string): boolean {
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
