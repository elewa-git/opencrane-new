/** @file Describe the services a Computer bridge supplies to a running turn. */

import { computerSessionConfiguration } from '../codex/codex-config.ts';
import type { JsonObject } from '../json/message.types.ts';
import type { Turn } from './input/turn-frame.types.ts';
import type { TurnDriver } from './driver/turn-driver.types.ts';

/** Show local tool activity only for sessions that allow it. */
export function notifyTerminal(driver: TurnDriver, input: Turn,
  event: JsonObject): void
{
  // Keep restricted turns out of the shared display because their local tools are disabled.
  if (computerSessionConfiguration(input).localTools) {
    driver.terminalNotification?.(input, event);
  }
}
