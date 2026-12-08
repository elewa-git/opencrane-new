import type { ChildProcess } from 'node:child_process';

export type CommandProgressMonitor = (child: ChildProcess, timeoutMs: number) => () => void;

export function monitorJourneyProgress(child: ChildProcess, timeoutMs: number) {
  let pendingLine = '';
  function expired() {
    child.kill();
  }
  let timer = setTimeout(expired, timeoutMs);
  function completedCheck(chunk: Buffer | string) {
    pendingLine += chunk.toString();
    let newline = pendingLine.indexOf('\n');
    while (newline !== -1) {
      const line = pendingLine.slice(0, newline);
      pendingLine = pendingLine.slice(newline + 1);
      if (line.startsWith('PASS ') || line.startsWith('SKIP ')) {
        // Keep the same stall limit after each finished check in this finite journey.
        clearTimeout(timer);
        timer = setTimeout(expired, timeoutMs);
      }
      newline = pendingLine.indexOf('\n');
    }
    // Bound partial output; only a complete check line can renew the timer.
    pendingLine = pendingLine.slice(-4096);
  }
  function dispose() {
    clearTimeout(timer);
    child.stdout?.off('data', completedCheck);
    child.off('close', dispose);
  }
  child.stdout?.on('data', completedCheck);
  child.once('close', dispose);
  return dispose;
}
