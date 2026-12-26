/** @file Read executor output from the supervisor pipe and notify the active turn. */

import { Socket } from 'node:net';
import { createInterface } from 'node:readline';
import { CodexNotification } from '../codex/notifications/methods.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { terminalCommandLimit } from './output/history/terminal-output.ts';

/** Watch the terminal descriptor for complete output messages. */
export function terminalInput(descriptor: number, notify: (event: JsonObject) => void): void
{
  // Read only the pipe inherited from the supervisor; shell tools cannot send to it.
  const options = { fd: descriptor };
  const input = new Socket(options);
  const readerOptions = { input };
  const reader = createInterface(readerOptions);
  /** Validate the incoming batch before sending terminal updates. */
  function received(line: string): void
  {
    const batch = jsonObject(JSON.parse(line));
    const outputs = batch['outputs'];
    if (!Array.isArray(outputs) || outputs.length > terminalCommandLimit) {
      return;
    }
    for (const output of outputs) {
      const params = jsonObject(output);
      if (typeof params['threadId'] !== 'string' || typeof params['itemId'] !== 'string'
        || typeof params['output'] !== 'string') {
        continue;
      }
      const event = { method: CodexNotification.CommandOutputSnapshot, params };
      notify(event);
    }
  }
  reader.on('line', received);
}
