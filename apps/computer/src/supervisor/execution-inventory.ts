/** @file Check Linux process and thread identities before reporting that execution stopped. */

import fs from 'node:fs';
import { desktopUserId, displayProcess, processDirectoryRoot } from '../terminal/display-lock.ts';
import { isTerminalProcess } from '../terminal/terminal-launch.ts';

/** Linux reports these states only after the thread has stopped executing. */
const InactiveTask = {
  /** A parent still needs to collect this thread's exit status. */
  Zombie: 'Z',
  /** The kernel is removing the thread. */
  Dead: 'X',
} as const;

const nodeProcess = 'node';
/** A parent outside this PID namespace appears as zero in the task status. */
const externalParent = '0';
/** The children file must be empty before a relay can count as idle. */
const noChildren = '';
/** After removing PID and name, index 19 holds field 22, the task start time. */
const startTimeIndex = 19;
const unavailableIdentity = 'Task identity unavailable';
const membershipChanged = 'Task membership changed';

/** Workspace and private user IDs whose tasks must stop. */
export const EXECUTION_UIDS: readonly number[] = [1001, 1003];

/** Read a task start time after checking the process number. */
function startTime(path: string, pid: string)
{
  const contents = fs.readFileSync(`${path}/stat`, 'utf8');
  const nameStart = contents.indexOf('(');
  const nameEnd = contents.lastIndexOf(')');
  // Read past the full process name because Linux permits spaces and brackets in it.
  const numberPrefix = contents.slice(0, nameStart);
  const observedPid = numberPrefix.trim();
  if (nameStart < 1 || nameEnd <= nameStart || observedPid !== pid) {
    throw new Error(unavailableIdentity);
  }
  const afterName = contents.slice(nameEnd + 1);
  const statistics = afterName.trim();
  const fields = statistics.split(/\s+/u);
  const started = fields[startTimeIndex];
  if (!started || !/^\d+$/u.test(started))
    throw new Error(unavailableIdentity);
  return started;
}

/** Refuse a result if Linux reused the process number. */
function requireSameTask(path: string, pid: string, started: string)
{
  if (startTime(path, pid) !== started)
    throw new Error('Task identity changed');
}

/** Check whether a running thread has one of the monitored user IDs. */
function isLiveTask(status: string, uids: readonly number[])
{
  const identities = /^Uid:[ \t]+(\d+)[ \t]+(\d+)[ \t]+(\d+)[ \t]+(\d+)[ \t]*$/mu.exec(status);
  if (!identities)
    throw new Error(unavailableIdentity);
  const state = /^State:[ \t]+([A-Zt])(?:[ \t]|$)/mu.exec(status)?.[1];
  if (!state)
    throw new Error('Task state unavailable');
  if (state === InactiveTask.Zombie || state === InactiveTask.Dead)
    return false;
  for (const identity of identities.slice(1)) {
    if (uids.includes(Number(identity)))
      return true;
  }
  return false;
}

/** Select numeric task directories in the process listing. */
function isTaskNumber(name: string)
{
  return /^\d+$/u.test(name);
}

/** List task numbers before inspecting their identities. */
function taskNumbers(directory: string)
{
  const names = fs.readdirSync(directory);
  return names.filter(isTaskNumber);
}

/** Require the inspected set of tasks to remain stable. */
function requireSameMembers(directory: string, before: readonly string[])
{
  const after = taskNumbers(directory);
  const members = new Set(after);
  if (before.length !== after.length)
    throw new Error(membershipChanged);
  for (const name of before) {
    if (!members.has(name))
      throw new Error(membershipChanged);
  }
}

type AllowedTask = (path: string, pid: string, started: string, status: string) => boolean;

/** Find a live matching thread without trusting a recycled process number. */
function hasLiveThread(directory: string, pid: string, uids: readonly number[],
  allowed?: AllowedTask)
{
  const processStarted = startTime(directory, pid);
  const taskDirectory = `${directory}/task`;
  const threads = taskNumbers(taskDirectory);
  let liveTask = false;
  for (const thread of threads) {
    const path = `${taskDirectory}/${thread}`;
    const threadStarted = startTime(path, thread);
    const status = fs.readFileSync(`${path}/status`, 'utf8');
    const live = isLiveTask(status, uids);
    const executing = live && !allowed?.(path, pid, processStarted, status);
    // Bind the status to one task even if its number is reused while we read it.
    requireSameTask(path, thread, threadStarted);
    if (executing)
      liveTask = true;
  }
  // A vanished leader may have handed work to a child outside this scan.
  requireSameTask(directory, pid, processStarted);
  requireSameMembers(taskDirectory, threads);
  return liveTask;
}

/** Inspect the process tree for any unexpected work by the monitored users. */
function hasLiveTasks(processRoot: string, uids: readonly number[], allowed?: AllowedTask)
{
  const processes = taskNumbers(processRoot);
  for (const pid of processes) {
    // Let every observation error refuse proof, including exits after seeing live work.
    if (hasLiveThread(`${processRoot}/${pid}`, pid, uids, allowed))
      return true;
  }
  requireSameMembers(processRoot, processes);
  return false;
}

/** Check whether the workspace or private user still has live work. */
export function hasLiveExecutionTasks(processRoot = processDirectoryRoot)
{
  return hasLiveTasks(processRoot, EXECUTION_UIDS);
}

/** Bind desktop checks to the launcher that started this display. */
export function desktopInventory(launcherPid: number)
{
  const launcher = String(launcherPid);
  const launcherPath = `${processDirectoryRoot}/${launcher}`;
  const launcherStarted = startTime(launcherPath, launcher);

  /** Recognise only the expected desktop processes and relays. */
  function allowed(path: string, pid: string, started: string, status: string)
  {
    const processName = fs.readFileSync(`${processDirectoryRoot}/${pid}/comm`, 'utf8');
    const name = processName.trim();
    const parent = /^PPid:[ \t]+(\d+)[ \t]*$/mu.exec(status)?.[1];
    if (!parent)
      throw new Error('Task parent unavailable');
    if (pid === launcher) {
      return started === launcherStarted && name === nodeProcess;
    }
    if (parent === launcher && name === displayProcess)
      return true;
    // Accept only the fixed terminal launched by the trusted desktop helper.
    if (isTerminalProcess(`${processDirectoryRoot}/${pid}`, parent, launcher)) {
      return true;
    }
    // Recognise only childless Node relays started outside the Pod's PID namespace.
    const children = fs.readFileSync(`${path}/children`, 'utf8');
    return parent === externalParent && name === nodeProcess && children.trim() === noChildren;
  }

  /** Verify the launcher before and after checking that no unexpected desktop task is live. */
  function quiet()
  {
    requireSameTask(launcherPath, launcher, launcherStarted);
    const unexpected = hasLiveTasks(processDirectoryRoot, [desktopUserId], allowed);
    requireSameTask(launcherPath, launcher, launcherStarted);
    return !unexpected;
  }
  return quiet;
}
