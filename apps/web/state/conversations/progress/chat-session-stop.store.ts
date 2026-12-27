/** @file Check the Stop command against the active assistant turn. */

import { signal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { TurnState } from '../turns/chat-state.types';
import { chatError } from '../requests/chat-session-http';
import type { StopScreen } from './chat-session-stop.types';

/** Keep Stop available after an unconfirmed request without reopening a completed turn. */
export class ChatSessionStopStore
{
  private readonly stoppingTurnIdValue = signal('');
  /** Disable a second Stop request while this turn awaits confirmation. */
  readonly stoppingTurnId = this.stoppingTurnIdValue.asReadonly();
  private readonly notConfirmedTurnId = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private readonly screen: StopScreen;

  /** Bind Stop to the current screen and its command checks. */
  constructor(screen: StopScreen)
  {
    this.screen = screen;
  }

  /** Request a stop for the active turn and look up an unconfirmed reply. */
  async stop(): Promise<void>
  {
    const turn = this.screen.active();
    const retrying = turn && this.notConfirmedTurnId() === turn.id;
    if (!turn || turn.state !== TurnState.Working || (this.screen.busy() && !retrying))
      return;
    const attempt = ++this.attempt;
    const commandId = `stop-${turn.id}-${crypto.randomUUID()}`;
    this.clearTimer();
    this.stoppingTurnIdValue.set(turn.id);
    this.notConfirmedTurnId.set('');
    this.screen.busy.set(true);
    this.screen.error.set('');
    this.startTimer(turn.id, attempt);
    try {
      await this.screen.request(`/api/conversations/${this.screen.selected()}/messages`, {
        id: commandId, stopTurnId: turn.id,
      });
      if (attempt !== this.attempt)
        return;
      await this.screen.catchUp(this.screen.selected(), this.screen.revision());
    } catch {
      if (attempt === this.attempt) {
        await this.checkAfterLostReply(turn.id, commandId, attempt);
      }
    } finally {
      if (attempt === this.attempt)
        this.screen.busy.set(false);
    }
  }

  /** Look up the stop command before offering another attempt. */
  private async checkAfterLostReply(
    turnId: string, commandId: string, attempt: number,
  ): Promise<void>
  {
    try {
      const recorded = await this.screen.recorded({ id: commandId,
        conversationId: this.screen.selected() });
      if (attempt !== this.attempt)
        return;
      if (!recorded) {
        this.screen.error.set('');
        this.markNotConfirmed(turnId);
        return;
      }
      await this.screen.catchUp(this.screen.selected(), this.screen.revision());
    } catch (error) {
      if (attempt === this.attempt)
        this.screen.fail(chatError.parse(error));
    }
  }

  /** Offer another attempt only for the turn still awaiting confirmation. */
  notConfirmedFor(turnId: string): boolean
  {
    return Boolean(turnId && this.notConfirmedTurnId() === turnId);
  }

  /** Clear the pending stop when the matching turn ends. */
  apply(row: ChatRow): void
  {
    if (row.type !== ConversationEvent.TurnCompleted && row.type !== ConversationEvent.TurnFailed
      && row.type !== ConversationEvent.OutputLost)
      return;
    const turnId = row.data['turnId'];
    if (typeof turnId !== 'string')
      return;
    if (this.stoppingTurnId() !== turnId && this.notConfirmedTurnId() !== turnId)
      return;
    this.reset();
  }

  /** Discard late replies and clear the previous turn's timer. */
  reset(): void
  {
    this.attempt += 1;
    this.clearTimer();
    this.stoppingTurnIdValue.set('');
    this.notConfirmedTurnId.set('');
  }

  /** Stop waiting after ten seconds if this attempt is still current. */
  private startTimer(turnId: string, attempt: number): void
  {
    const confirmationTimeoutMs = 10_000;
    const expire = this.confirmationExpired.bind(this, turnId, attempt);
    this.timer = setTimeout(expire, confirmationTimeoutMs);
  }

  /** Ignore a timer that belongs to a previous turn or Stop request. */
  private confirmationExpired(turnId: string, attempt: number): void
  {
    if (attempt !== this.attempt || this.stoppingTurnId() !== turnId)
      return;
    this.markNotConfirmed(turnId);
  }

  /** Keep the turn available for a retry after confirmation fails. */
  private markNotConfirmed(turnId: string): void
  {
    this.clearTimer();
    this.stoppingTurnIdValue.set('');
    this.notConfirmedTurnId.set(turnId);
  }

  /** Prevent a stale timeout from changing the next attempt. */
  private clearTimer(): void
  {
    if (this.timer)
      clearTimeout(this.timer);
    this.timer = undefined;
  }
}
