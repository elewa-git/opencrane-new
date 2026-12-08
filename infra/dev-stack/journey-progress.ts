import type { ChildProcess } from 'node:child_process';

export type CommandProgressMonitor = (child: ChildProcess, timeoutMs: number) => () => void;

export function monitorJourneyProgress(child: ChildProcess, timeoutMs: number) {
  function expired() {
    child.kill();
  }
  const timer = setTimeout(expired, timeoutMs);
  function dispose() {
    clearTimeout(timer);
    child.off('close', dispose);
  }
  child.once('close', dispose);
  return dispose;
}
