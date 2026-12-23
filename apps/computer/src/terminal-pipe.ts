import { Socket } from 'node:net';
import type { Writable } from 'node:stream';
import type { ExecutorOutputBatch } from './terminal-output.ts';
import type { TerminalSnapshot } from './terminal-mirror.ts';

// Keep only the newest screen while the desktop pipe is busy. Never delay assistant work.
export function terminalWriter(socket: Writable) {
  let pending: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  function flush(): void {
    timer = undefined;
    if (socket.destroyed || socket.writableNeedDrain || pending === undefined) {
      return;
    }
    const frame = pending;
    pending = undefined;
    socket.write(frame);
  }
  function disconnected(): void {
    pending = undefined;
    if (timer) {
      clearTimeout(timer);
    }
  }
  socket.on('drain', flush);
  socket.on('error', disconnected);
  socket.on('close', disconnected);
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

export function terminalPipe(descriptor: number) {
  const options = { fd: descriptor };
  const socket = new Socket(options);
  return terminalWriter(socket);
}
