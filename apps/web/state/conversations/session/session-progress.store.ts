/** @file Track computer recovery, reconnect times and spoken progress for one assistant visit. */

import { computed, signal } from '@angular/core';
import { computerStateSchema } from '@opencrane/protocol-chat-feed';
import type { ComputerState } from '@opencrane/protocol-chat-feed/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';

import type { HistoryPage } from '../requests/history-page.types';
import { applyComputerMessage, updateComputerStatus } from '../progress/chat-session-status';
import type { ComputerMessageState } from '../progress/chat-session-status.types';

const noRecordedTime = '';

/** Apply only the status reported for the current visit and clear it on a change of session. */
export class SessionProgressStore
{
  private readonly status: ComputerMessageState = {
    computer: signal<ComputerState>(computerStateSchema.enum.ready),
    dispatcherReady: signal(true),
    computerRecovered: signal(false),
    computerLostAt: signal(noRecordedTime),
    announcement: signal(''),
  };
  private readonly connectedAt = signal(noRecordedTime);

  /** Show whether the selected assistant can receive work. */
  readonly computer = this.status.computer.asReadonly();
  /** Keep the composer and all recovery controls in step while the computer restarts. */
  readonly recovering = computed(this.isRecovering.bind(this));
  /** Distinguish a delayed startup from a dispatcher waiting for maintenance. */
  readonly dispatcherReady = this.status.dispatcherReady.asReadonly();
  /** Offer recovery only when the computer has returned. */
  readonly computerRecovered = this.status.computerRecovered.asReadonly();
  /** Match the reported loss to the interrupted turn. */
  readonly computerLostAt = this.status.computerLostAt.asReadonly();
  /** Speak the latest progress without copying private message text. */
  readonly announcement = this.status.announcement.asReadonly();
  /** Record the connection that finished reading its missing messages. */
  readonly reconnectedAt = this.connectedAt.asReadonly();

  /** Follow the computer status supplied by the last checked page or live update. */
  private isRecovering(): boolean
  {
    return this.computer() === computerStateSchema.enum.recovering;
  }

  /** A full or incremental page supplies the current computer and any recovery details. */
  applyPage(feed: HistoryPage): void
  {
    this.updateComputer(feed.computerState);
    this.status.dispatcherReady.set(feed.dispatcherReady ?? true);
    this.recordRecovery(feed.computerRecovered ?? false, feed.computerLostAt ?? noRecordedTime);
  }

  /** A live message can omit fields that have not changed. */
  receive(message: ServerMessage): void
  {
    applyComputerMessage(this.status, message);
  }

  /** Explain when a recovering computer can accept another message. */
  updateComputer(computer: ComputerState): void
  {
    updateComputerStatus(this.status.computer, this.status.announcement, computer);
  }

  /** Keep the reported loss time with the recovery it describes. */
  recordRecovery(recovered: boolean, lostAt: string): void
  {
    this.status.computerRecovered.set(recovered);
    this.status.computerLostAt.set(lostAt);
  }

  /** Drop old recovery details without announcing that a different computer has recovered. */
  resetComputer(): void
  {
    this.status.computer.set(computerStateSchema.enum.ready);
    this.recordRecovery(false, noRecordedTime);
  }

  /** Replace the current announcement after a checked update. */
  announce(message: string): void
  {
    this.status.announcement.set(message);
  }

  /** Show the time at which the current live connection caught up. */
  reconnected(time: string): void
  {
    this.connectedAt.set(time);
  }

  /** Discard a reconnect notice that belongs to older messages or another conversation. */
  clearReconnect(): void
  {
    this.connectedAt.set(noRecordedTime);
  }
}
