/** @file Publish the latest terminal state across the local process boundary. */

import { Socket } from 'node:net';
import type { Writable } from 'node:stream';
import type { ExecutorOutputBatch } from './history/terminal-output.types.ts';
import type { TerminalSnapshot } from './history/terminal-snapshot.types.ts';

// Keep only the newest screen while the desktop pipe is busy. Never delay assistant work.
/** Queue snapshots for an attached terminal reader. */
export function terminalWriter(socket: Writable) {
  let pending: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  /** Send the pending snapshot when the stream can accept it. */
  function flush(): void {
    timer = undefined;
    if (socket.destroyed || socket.writableNeedDrain || pending === undefined) {
      return;
    }
    const frame = pending;
    pending = undefined;
    socket.write(frame);
  }
  /** Discard queued output and release its timer after a disconnect. */
  function disconnected(): void {
    pending = undefined;
    if (timer) {
      clearTimeout(timer);
    }
  }
  socket.on('drain', flush);
  socket.on('error', disconnected);
  socket.on('close', disconnected);
  /** Replace an older update or immediately deliver the final state. */
  function publish(snapshot: TerminalSnapshot | ExecutorOutputBatch, immediate = false): void {
    if (socket.destroyed) {
      return;
    }
    pending = JSON.stringify(snapshot) + '\n';
    // Send a checked final line before Codex can report command completion.
    if (immediate) {
      if (timer) {
        clearTimeout(timer);
      }
      flush();
      return;
    }
    if (!timer) {
      timer = setTimeout(flush, 100);
    }
  }
  return publish;
}

/** Open the supervisor's terminal pipe for outgoing snapshots. */
export function terminalPipe(descriptor: number) {
  const options = { fd: descriptor };
  const socket = new Socket(options);
  return terminalWriter(socket);
}
