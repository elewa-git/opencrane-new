/** @file Prepare the display socket directory without disturbing another live desktop. */

import {
  closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync,
  readFileSync, unlinkSync,
} from 'node:fs';
import { basename, dirname } from 'node:path';

/** Linux account that owns the display lock and runs the trusted desktop helpers. */
export const desktopUserId = 1002;

const temporaryDirectory = '/tmp';
/** Read the kernel's process records when checking which desktop is running. */
export const processDirectoryRoot = '/proc';
const missingPath = 'ENOENT';
const existingPath = 'EEXIST';
/** Match the display process started by the desktop launcher. */
export const displayProcess = 'Xvnc';
/** Use display one for both startup and checks of a previous desktop. */
export const displayName = ':1';
const displaySocketPermissions = 0o711;

/** Recognise a missing lock file without swallowing other errors. */
function isMissingFile(error: NodeJS.ErrnoException): boolean
{
  return error.code === missingPath;
}

/** Open a trusted directory and verify its owner before making changes. */
function openOwnedDirectory(path: string, owner: number): number
{
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
  const information = fstatSync(descriptor);
  if (!information.isDirectory() || information.uid !== owner) {
    closeSync(descriptor);
    throw new Error('Unsafe display directory');
  }
  return descriptor;
}

/** Give the shared temporary directory the permissions needed by display clients. */
export function prepareTemporaryDirectory(path = temporaryDirectory): void
{
  const descriptor = openOwnedDirectory(path, 0);
  try {
    // Prevent other users replacing desktop files in the shared temporary volume.
    fchmodSync(descriptor, 0o1777);
  } finally {
    closeSync(descriptor);
  }
}

/** Check whether this process is the server for display one. */
function isDisplayOneServer(processRoot: string, pid: number): boolean
{
  const processDirectory = `${processRoot}/${pid}`;
  const name = readFileSync(`${processDirectory}/comm`, 'utf8');
  const processName = name.trim();
  const commandLine = readFileSync(`${processDirectory}/cmdline`, 'utf8');
  const argumentsList = commandLine.split('\0');
  return processName === displayProcess && argumentsList.includes(displayName);
}

/** Check the lock's recorded owner against the active display server. */
function hasLiveDisplayServer(contents: string, processRoot: string): boolean
{
  const pid = Number(contents.trim());
  if (!Number.isSafeInteger(pid) || pid < 1)
    return false;
  try {
    return isDisplayOneServer(processRoot, pid);
  } catch (error) {
    if (error instanceof Error && isMissingFile(error))
      return false;
    throw error;
  }
}

/** Remove a lock only after verifying that the display is no longer in use. */
function removeCheckedLock(path: string, processRoot: string, owner: number): void
{
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  let descriptor: number;
  try {
    descriptor = openSync(path, flags);
  } catch (error) {
    if (error instanceof Error && isMissingFile(error))
      return;
    throw error;
  }
  try {
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.uid !== owner || opened.nlink !== 1 || (opened.mode & 0o022)) {
      throw new Error('Unsafe display lock');
    }
    if (hasLiveDisplayServer(readFileSync(descriptor, 'utf8'), processRoot))
      return;
    const current = lstatSync(path);
    if (current.dev !== opened.dev || current.ino !== opened.ino) {
      throw new Error('Display lock changed before removal');
    }
    // The checked parent and sticky bit prevent an untrusted UID replacing this inode.
    // Run before Xvnc starts, so the trusted desktop user cannot be creating a new lock.
    unlinkSync(path);
  } finally {
    closeSync(descriptor);
  }
}

/** Clean up a stale display lock before starting the desktop. */
export function removeStaleDisplayLock(
  lockPath: string, processRoot = processDirectoryRoot, owner = process.getuid!(),
): void
{
  const parent = openOwnedDirectory(dirname(lockPath), process.getuid!());
  try {
    const information = fstatSync(parent);
    if ((information.mode & 0o022) && !(information.mode & 0o1000)) {
      throw new Error('Display lock parent needs the sticky bit');
    }
    removeCheckedLock(`/proc/self/fd/${parent}/${basename(lockPath)}`, processRoot, owner);
  } finally {
    closeSync(parent);
  }
}

/** Create the display socket directory with restricted permissions. */
export function prepareDisplaySocketDirectory(path: string): void
{
  try {
    mkdirSync(path, { mode: displaySocketPermissions });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === existingPath))
      throw error;
  }
  restrictDisplaySocketDirectory(path);
}

/** Limit access to the verified display socket directory. */
export function restrictDisplaySocketDirectory(path: string): void
{
  const descriptor = openOwnedDirectory(path, process.getuid!());
  try {
    // Let other users connect to the socket without letting them create files here.
    fchmodSync(descriptor, displaySocketPermissions);
  } finally {
    closeSync(descriptor);
  }
}
