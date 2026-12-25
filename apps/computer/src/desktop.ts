/** @file Start the display and read-only terminal for the assistant's computer. */

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { startTerminal } from './terminal/terminal-desktop.ts';
import {
  displayName, displayProcess, processDirectoryRoot,
  prepareDisplaySocketDirectory, removeStaleDisplayLock, restrictDisplaySocketDirectory,
} from './terminal/display-lock.ts';

const desktopUserId = 1002;
const passwordBytes = 24;
const socketReadyTimeoutMs = 5000;
const socketPollIntervalMs = 50;
const permissionCheckIntervalMs = 250;

const DesktopAccount = {
  /** Watch the session without sending any keyboard or pointer input. */
  Viewer: 'viewer',
  /** Allow the person who took control to send input. */
  Requester: 'requester',
} as const;

// Clear a lock left in disk-backed /tmp when this container restarts in its Pod.
removeStaleDisplayLock('/tmp/.X1-lock', processDirectoryRoot, desktopUserId);

if (!process.setgroups || !process.setgid || !process.setuid)
  throw new Error('Linux required');
process.setgroups([]);
process.setgid(desktopUserId);
process.setuid(desktopUserId);
prepareDisplaySocketDirectory('/tmp/.X11-unix');
process.env['HOME'] = '/home/desktop';
mkdirSync('/home/desktop/.vnc', { recursive: true, mode: 0o700 });

/** Give each desktop account a different password for the lifetime of this process. */
function desktopPassword(): string
{
  const bytes = randomBytes(passwordBytes);
  return bytes.toString('hex');
}

const passwords = {
  [DesktopAccount.Viewer]: desktopPassword(),
  [DesktopAccount.Requester]: desktopPassword(),
};
for (const [name, password] of Object.entries(passwords)) {
  const permissions = name === DesktopAccount.Viewer ? ['-r'] : ['-r', '-w'];
  const options = { input: `${password}\n${password}\n` };
  execFileSync('kasmvncpasswd', ['-u', name, ...permissions], options);
}
writeFileSync('/home/desktop/credentials.json', JSON.stringify(passwords), { mode: 0o600 });
const child = spawn(displayProcess, [displayName, '-geometry', '800x600', '-depth', '24', '-interface', '0.0.0.0',
  '-websocketPort', '6901', '-httpd', '/usr/share/kasmvnc/www', '-disableBasicAuth', '0',
  '-KasmPasswordFile', '/home/desktop/.kasmpasswd', '-SecurityTypes', 'None',
  '-publicIP', '127.0.0.1', '-sslOnly', '0', '-localhost', '0', '-AcceptKeyEvents', '1', '-AcceptPointerEvents', '1',
  '-AlwaysShared', '-ac', '-Log', '*:stdout:30'], { stdio: 'inherit' });
child.on('error', exitAfterDisplayLoss);
child.on('exit', exitAfterDisplayLoss);
process.on('SIGTERM', terminateDisplay);

/** Ask the display to shut down when the desktop receives a termination signal. */
function terminateDisplay(): void
{
  child.kill('SIGTERM');
}

/** Stop the desktop if the display process fails or exits. */
function exitAfterDisplayLoss(): never
{
  process.exit(1);
}

/** Restrict the display socket directory while starting the server. */
async function protectDisplaySocketDirectory(): Promise<void>
{
  const socketPath = '/tmp/.X11-unix/X1';
  const deadline = Date.now() + socketReadyTimeoutMs;
  while (!existsSync(socketPath)) {
    if (Date.now() >= deadline)
      throw new Error('Xvnc did not create its display socket');
    await wait(socketPollIntervalMs);
  }
  restrictDisplaySocketDirectory('/tmp/.X11-unix');
  startTerminal(stopDisplayServer);
  const permissionTimer = setInterval(restoreDisplaySocketPermissions, permissionCheckIntervalMs);
  permissionTimer.unref();
}

/** Restore the expected access mode once the display socket exists. */
function restoreDisplaySocketPermissions(): void
{
  restrictDisplaySocketDirectory('/tmp/.X11-unix');
}

const displayReady = protectDisplaySocketDirectory();
displayReady.catch(stopDisplayServer);

/** Terminate the display server when the required desktop process stops. */
function stopDisplayServer(): void
{
  terminateDisplay();
  exitAfterDisplayLoss();
}

