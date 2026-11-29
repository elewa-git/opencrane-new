import { Socket } from 'node:net';
import type { TerminalSnapshot } from './terminal-mirror.ts';

// Keep only the newest screen while the desktop pipe is busy. Never delay assistant work.
export function terminalPipe(descriptor: number) {
  const options = { fd: descriptor };
  const socket = new Socket(options);
  let pending: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  function flush(): void {
    timer = undefined;
    if (socket.destroyed || socket.writableNeedDrain || pending === undefined) return;
    const frame = pending;
    pending = undefined;
    socket.write(frame);
  }
  function disconnected(): void {
    pending = undefined;
    if (timer) clearTimeout(timer);
  }
  socket.on('drain', flush);
  socket.on('error', disconnected);
  socket.on('close', disconnected);
  function publish(snapshot: TerminalSnapshot): void {
    if (socket.destroyed) return;
    pending = JSON.stringify(snapshot) + '\n';
    if (!timer) timer = setTimeout(flush, 100);
  }
  return publish;
}
