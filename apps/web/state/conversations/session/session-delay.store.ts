/** @file Retry a failed conversation list and measure a continuous wait for an assistant. */

import { computed, effect, signal, type EffectCleanupRegisterFn, type Signal } from '@angular/core';

import type { SessionWaitReason } from '../progress/chat-session-status.types';
import { shouldShowMaintenance } from '../turns/chat-state';

const retrySeconds = 6;
const millisecondsPerSecond = 1_000;

/** Cancel each timer as soon as the page no longer shows the corresponding delay. */
export class SessionDelayStore
{
  private readonly countdown = signal(retrySeconds);
  private readonly elapsed = signal(0);
  private readonly listUnavailable: Signal<boolean>;
  private readonly waiting: Signal<SessionWaitReason>;
  private readonly dispatcherReady: Signal<boolean>;
  private readonly reload: () => Promise<void>;

  /** Show how many seconds remain before another attempt to load the list. */
  readonly retryIn = this.countdown.asReadonly();
  /** Count only the time spent waiting for this reply or connection. */
  readonly waitSeconds = this.elapsed.asReadonly();

  /** Offer the maintenance notice only after the current wait passes its threshold. */
  readonly waitingForMaintenance = computed(this.showMaintenance.bind(this));

  /** Follow the selection that owns the retry and the workspace’s current wait reason. */
  constructor(
    listUnavailable: Signal<boolean>,
    waiting: Signal<SessionWaitReason>,
    dispatcherReady: Signal<boolean>,
    reload: () => Promise<void>,
  )
  {
    this.listUnavailable = listUnavailable;
    this.waiting = waiting;
    this.dispatcherReady = dispatcherReady;
    this.reload = reload;
  }

  /** Account for a slow dispatcher as well as time spent waiting for a reply. */
  private showMaintenance(): boolean
  {
    return shouldShowMaintenance(this.waiting(), this.waitSeconds(), this.dispatcherReady());
  }

  /** Start after the session has connected the list, history and loading signals. */
  start(): void
  {
    effect(this.watchList.bind(this));
    effect(this.watchDelay.bind(this));
  }

  /** Give each failed load a fresh countdown before checking the list again. */
  private watchList(onCleanup: EffectCleanupRegisterFn): void
  {
    if (!this.listUnavailable())
      return;
    this.countdown.set(retrySeconds);
    const timer = setInterval(this.countDown.bind(this), millisecondsPerSecond);
    onCleanup(clearInterval.bind(null, timer));
  }

  /** Ask the session to retry exactly when the visible countdown reaches zero. */
  private countDown(): void
  {
    const remaining = this.countdown() - 1;
    this.countdown.set(remaining);
    if (remaining === 0)
      void this.reload();
  }

  /** Reset the delay when the reason changes, even if another wait starts immediately. */
  private watchDelay(onCleanup: EffectCleanupRegisterFn): void
  {
    const reason = this.waiting();
    this.elapsed.set(0);
    if (!reason)
      return;
    const timer = setInterval(this.countSecond.bind(this), millisecondsPerSecond);
    onCleanup(clearInterval.bind(null, timer));
  }

  /** Let the maintenance notice measure the current wait in whole seconds. */
  private countSecond(): void
  {
    this.elapsed.set(this.elapsed() + 1);
  }
}
