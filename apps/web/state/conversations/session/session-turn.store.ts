/** @file Derive the visible assistant turns and files from the current conversation’s rows. */

import { computed, type Signal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

import { uploadedFile } from '../../files/records/saved-upload';
import type { UploadBatchStore } from '../../files/uploads/upload-batch.store';
import { uploadWaitReason } from '../files/chat-session-upload';
import {
  isActiveTurn, lastConfirmedTurnAt, recoveredLostTurn, transcript,
} from '../turns/chat-state';
import type { Turn } from '../turns/chat-state.types';
import type { SessionProgressStore } from './session-progress.store';

/** Share one rendering of the transcript between the composer, Stop and recovery notices. */
export class SessionTurnStore
{
  private readonly rows: Signal<ChatRow[]>;
  private readonly memberId: Signal<string>;
  private readonly stoppingTurnId: () => string;
  private readonly uploads: UploadBatchStore;
  private readonly progress: SessionProgressStore;

  /** Show saved messages and locally confirmed submissions in reading order. */
  readonly turns = computed(this.visibleTurns.bind(this));
  /** Offer Stop for the latest unfinished reply. */
  readonly active = computed(this.lastActive.bind(this));
  /** Show when the assistant last confirmed a reply. */
  readonly lastConfirmedTurnAt = computed(this.lastConfirmation.bind(this));
  /** Offer recovery for a reply interrupted by the last computer failure. */
  readonly recoveredLostTurn = computed(this.interrupted.bind(this));
  /** Offer only files with a checked upload record. */
  readonly attachments = computed(this.savedFiles.bind(this));
  /** Explain why the next message must wait for a transfer. */
  readonly uploadWaitReason = computed(this.uploadDelay.bind(this));

  /** Read the stop request lazily because Stop also follows the active turn. */
  constructor(
    rows: Signal<ChatRow[]>,
    memberId: Signal<string>,
    stoppingTurnId: () => string,
    uploads: UploadBatchStore,
    progress: SessionProgressStore,
  )
  {
    this.rows = rows;
    this.memberId = memberId;
    this.stoppingTurnId = stoppingTurnId;
    this.uploads = uploads;
    this.progress = progress;
  }

  /** Keep pending or dismissed attachments out of the saved message list. */
  private visibleTurns(): Turn[]
  {
    const pending = [...this.uploads.confirmedIds(), ...this.uploads.hiddenIds()];
    return transcript(this.rows(), this.memberId(), this.stoppingTurnId(), pending);
  }

  /** Select the newest reply that has yet to reach a final state. */
  private lastActive(): Turn | undefined
  {
    const turns = this.turns();
    const active = turns.filter(isActiveTurn);
    return active.at(-1);
  }

  /** Use the time of the saved reply even after a reconnect. */
  private lastConfirmation(): string
  {
    return lastConfirmedTurnAt(this.turns());
  }

  /** Match a recovered computer with the reply interrupted at the time of loss. */
  private interrupted(): boolean
  {
    const recovered = this.progress.computerRecovered();
    return recoveredLostTurn(recovered, this.progress.computerLostAt(), this.turns());
  }

  /** Skip messages and invalid file records while preserving upload order. */
  private savedFiles()
  {
    const files: NonNullable<ReturnType<typeof uploadedFile>>[] = [];
    for (const row of this.rows()) {
      const file = uploadedFile(row);
      if (file)
        files.push(file);
    }
    return files;
  }

  /** Separate a file still uploading from one waiting to reach the assistant. */
  private uploadDelay(): string
  {
    const busy = this.uploads.batchRunning() || this.uploads.uploading() || this.uploads.hasQueued();
    return uploadWaitReason(busy, this.uploads.awaitingDelivery());
  }
}
