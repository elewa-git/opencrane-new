/** @file Retire old provider readings on Account, Spending and Chat. */

import { computed, DestroyRef, effect, inject, signal, type Signal } from '@angular/core';
import {
  CHATGPT_USAGE_MAX_AGE_SECONDS, currentChatGptUsage, type ChatGptUsage,
} from '@opencrane/protocol-models-chatgpt';

/** Wake as soon as any part of the displayed usage needs to be checked again. */
function nextUsageExpiry(usage: ChatGptUsage): number
{
  let deadline = usage.checkedAt + CHATGPT_USAGE_MAX_AGE_SECONDS;
  for (const limit of usage.windows)
  {
    deadline = Math.min(deadline, limit.resetsAt);
  }
  for (const expiry of usage.manualResets?.expiresAt ?? [])
  {
    deadline = Math.min(deadline, expiry);
  }
  return deadline;
}

/** Retire the same figures in chat and settings, including after a background tab wakes. */
export function currentPlanUsage(read: () => ChatGptUsage | undefined): Signal<ChatGptUsage | undefined>
{
  const clock = signal(0);
  const current = computed(readCurrent);
  effect(scheduleExpiry);
  document.addEventListener('visibilitychange', wake);
  const owner = inject(DestroyRef);
  owner.onDestroy(stop);
  return current;

  /** Recheck the provider timestamps whenever the account or clock changes. */
  function readCurrent()
  {
    clock();
    return currentChatGptUsage(read(), Math.floor(Date.now() / 1000));
  }

  /** Replace the previous timer when a newer snapshot arrives. */
  function scheduleExpiry(cleanup: (cancel: () => void) => void)
  {
    const usage = current();
    if (!usage)
      return;
    const timer = setTimeout(wake, nextUsageExpiry(usage) * 1000 - Date.now());
    cleanup(cancel);

    /** Release the pending timer on a change of mode or account. */
    function cancel()
    {
      clearTimeout(timer);
    }
  }

  /** Re-evaluate the reading without making a provider request. */
  function wake()
  {
    clock.set(Date.now());
  }

  /** Release the visibility listener when the view closes. */
  function stop()
  {
    document.removeEventListener('visibilitychange', wake);
  }
}
