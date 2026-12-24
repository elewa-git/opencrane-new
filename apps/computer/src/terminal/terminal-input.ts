/** @file Read executor output from the supervisor pipe and notify the active turn. */

import { Socket } from 'node:net';
import { createInterface } from 'node:readline';
import { record } from '../codex/http.ts';
import { terminalCommandLimit } from './output/history/terminal-output.ts';

/** Watch the terminal descriptor for complete output messages. */
export function terminalInput(descriptor: number, notify: (event: unknown) => void): void {
  // Read only the pipe inherited from the supervisor; shell tools cannot send to it.
  const options = { fd: descriptor };
  const input = new Socket(options);
  const readerOptions = { input };
  const reader = createInterface(readerOptions);
  /** Validate the incoming batch before sending terminal updates. */
  function received(line: string): void {
    const batch = record(JSON.parse(line));
    const outputs = batch['outputs'];
    if (!Array.isArray(outputs) || outputs.length > terminalCommandLimit) {
      return;
    }
    for (const output of outputs) {
      const params = record(output);
      if (typeof params['threadId'] !== 'string' || typeof params['itemId'] !== 'string'
        || typeof params['output'] !== 'string') {
        continue;
      }
      const event = { method: 'item/commandExecution/outputSnapshot', params };
      notify(event);
    }
  }
  reader.on('line', received);
}
