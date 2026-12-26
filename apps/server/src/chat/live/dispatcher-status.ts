/** @file Report dev dispatcher availability to chat history and live subscriptions. */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// Linux reports state and start time after the process name in /proc/<pid>/stat.
const zombieProcess = 'Z';
const startTimeIndex = 19;
const stateIndex = 0;

/** Verify that the stored process id still belongs to the original live dispatcher. */
async function recordedDispatcherPid(markerFile: string): Promise<number | undefined>
{
  const processFile = join(dirname(markerFile), 'dispatcher.pid');
  const rawRecord = await readFile(processFile, 'utf8');
  const record = rawRecord.trim();
  const [pidText, recordedStart] = record.split(' ');
  if (!pidText || !/^[1-9][0-9]*$/.test(pidText) || !recordedStart ||
      !/^[0-9]+$/.test(recordedStart))
    return undefined;
  const pid = Number(pidText);
  if (!Number.isSafeInteger(pid))
    return undefined;
  const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
  const afterName = stat.lastIndexOf(')') + 2;
  const stateAndFields = stat.slice(afterName);
  const fields = stateAndFields.split(' ');
  if (fields[stateIndex] === zombieProcess || fields[startTimeIndex] !== recordedStart)
    return undefined;
  return pid;
}

/** Read the private dev stack marker. Production has no marker and reports ready. */
export async function dispatcherReady(file: string | undefined): Promise<boolean>
{
  if (!file)
    return true;
  try {
    const rawMarker = await readFile(file, 'utf8');
    const text = rawMarker.trim();
    if (!/^[1-9][0-9]*$/.test(text))
      return false;
    const pid = Number(text);
    if (!Number.isSafeInteger(pid))
      return false;
    // Match the stack's process start record so a reused PID cannot hide an outage.
    const currentPid = await recordedDispatcherPid(file);
    return pid === currentPid;
  } catch {
    // Treat missing or stale markers as waiting without showing server details to members.
    return false;
  }
}
