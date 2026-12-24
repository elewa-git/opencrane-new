/** @file Check the Stop command against the active assistant turn. */

import { signal, type WritableSignal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol';
import { chatError } from '../requests/chat-session-http';
import type { StopChatCommand } from '../requests/chat-session-http.types';
import type { Turn } from '../turns/chat-state.types';

export type StopScreen = {
  active(): Turn | undefined;
  busy: WritableSignal<boolean>;
  error: WritableSignal<string>;
  selected(): string;
  revision(): number;
  request(path: string, body: StopChatCommand): Promise<void>;
  catchUp(conversationId: string, revision: number): Promise<void>;
  recorded(command: { id: string; conversationId: string }): Promise<boolean>;
  fail(error: Error): void;
};

/** Keep Stop available after an unconfirmed request without reopening a completed turn. */
export class ChatSessionStopStore {
  private readonly stoppingTurnIdValue = signal('');
  /** Disable a second Stop request while this turn awaits confirmation. */
  readonly stoppingTurnId = this.stoppingTurnIdValue.asReadonly();
  private readonly notConfirmedTurnId = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private readonly screen: StopScreen;

  /** Bind Stop to the current screen and its command checks. */
  constructor(screen: StopScreen) { this.screen = screen; }

  /** Request a stop for the active turn and look up an unconfirmed reply. */
  async stop(): Promise<void> {
    const turn = this.screen.active();
    const retrying = turn && this.notConfirmedTurnId() === turn.id;
    if (!turn || turn.state !== 'working' || (this.screen.busy() && !retrying)) return;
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
      if (attempt !== this.attempt) return;
      await this.screen.catchUp(this.screen.selected(), this.screen.revision());
    } catch {
      if (attempt === this.attempt) {
        await this.checkAfterLostReply(turn.id, commandId, attempt);
      }
    } finally {
      if (attempt === this.attempt) this.screen.busy.set(false);
    }
  }

  /** Look up the stop command before offering another attempt. */
  private async checkAfterLostReply(
    turnId: string, commandId: string, attempt: number,
  ): Promise<void> {
    try {
      const recorded = await this.screen.recorded({ id: commandId,
        conversationId: this.screen.selected() });
      if (attempt !== this.attempt) return;
      if (!recorded) {
        this.screen.error.set('');
        this.markNotConfirmed(turnId);
        return;
      }
      await this.screen.catchUp(this.screen.selected(), this.screen.revision());
    } catch (error) {
      if (attempt === this.attempt) this.screen.fail(chatError.parse(error));
    }
  }

  /** Offer another attempt only for the turn still awaiting confirmation. */
  notConfirmedFor(turnId: string): boolean {
    return Boolean(turnId && this.notConfirmedTurnId() === turnId);
  }

  /** Clear the pending stop when the matching turn ends. */
  apply(row: ChatRow): void {
    if (row.type !== 'agent.turn_completed' && row.type !== 'agent.turn_failed'
      && row.type !== 'agent.output_lost') return;
    const turnId = row.data['turnId'];
    if (typeof turnId !== 'string') return;
    if (this.stoppingTurnId() !== turnId && this.notConfirmedTurnId() !== turnId) return;
    this.reset();
  }

  /** Discard late replies and clear the previous turn's timer. */
  reset(): void {
    this.attempt += 1;
    this.clearTimer();
    this.stoppingTurnIdValue.set('');
    this.notConfirmedTurnId.set('');
  }

  /** Stop waiting after ten seconds if this attempt is still current. */
  private startTimer(turnId: string, attempt: number): void {
    this.timer = setTimeout(() => {
      if (attempt !== this.attempt || this.stoppingTurnId() !== turnId) return;
      this.markNotConfirmed(turnId);
    }, 10_000);
  }

  /** Keep the turn available for a retry after confirmation fails. */
  private markNotConfirmed(turnId: string): void {
    this.clearTimer();
    this.stoppingTurnIdValue.set('');
    this.notConfirmedTurnId.set(turnId);
  }

  /** Prevent a stale timeout from changing the next attempt. */
  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
