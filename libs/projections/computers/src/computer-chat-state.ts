/**
 * @file Work out what a chat may say about its Computer from the Computer’s recorded events.
 *
 * The Computer projection saves the result so that a chat can show a restart or a recovery.
 */
/** Describe the Computer as someone in the chat sees it. */
export interface ComputerChatState {
  /** Say whether the Computer can work, is starting or is being replaced after a loss. */
  computerState: 'ready' | 'starting' | 'recovering';
  /** Show that the Computer became ready again after it was lost. */
  computerRecovered: boolean;
  /** Give the time of the latest loss, even after recovery. */
  computerLostAt: string | undefined;
}

/**
 * Continue from the previous state with the next events, in order. After a loss the Computer stays
 * in recovery until it is ready again or retired.
 */
export function lifecycleComputerState(lifecycle: { event: { type: string; time: string } }[],
  previous?: ComputerChatState): ComputerChatState {
  let computerState: 'ready' | 'starting' | 'recovering' = previous?.computerState ?? 'starting';
  let computerRecovered = previous?.computerRecovered ?? false;
  let computerLostAt = previous?.computerLostAt;
  for (const row of lifecycle) {
    if (row.event.type === 'computer.lost') {
      computerState = 'recovering';
      computerRecovered = false;
      computerLostAt = row.event.time;
      continue;
    }
    // Keep recovery visible during a replacement claim; only ready confirms recovery.
    if (row.event.type === 'computer.claimed') {
      if (computerState !== 'recovering') computerState = 'starting';
      computerRecovered = false;
      continue;
    }
    if (row.event.type === 'computer.ready') {
      computerRecovered = computerState === 'recovering';
      computerState = 'ready';
      continue;
    }
    if (row.event.type === 'computer.suspended' || row.event.type === 'computer.resumed') {
      if (computerState !== 'recovering') computerState = 'starting';
      computerRecovered = false;
      continue;
    }
    if (row.event.type === 'computer.retired') {
      computerState = 'starting';
      computerRecovered = false;
    }
  }
  return { computerState, computerRecovered, computerLostAt };
}
