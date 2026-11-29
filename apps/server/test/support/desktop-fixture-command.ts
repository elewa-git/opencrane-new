const launch = `
import { chownSync } from 'node:fs';
import { spawn } from 'node:child_process';
chownSync('/home/desktop', 1002, 1002);
const desktopArguments = ['--no-new-privs', '/usr/local/bin/node', '--disable-sigusr1',
  '--experimental-strip-types', '/app/src/desktop.ts'];
const desktopOptions = { stdio: ['ignore', 'inherit', 'inherit', 'pipe'] };
const desktop = spawn('/usr/bin/setpriv', desktopArguments, desktopOptions);
function failed() {
  process.exit(1);
}
function finished(code) {
  process.exit(code ?? 1);
}
function stopped() {
  process.exit(0);
}
desktop.on('error', failed);
desktop.on('exit', finished);
process.on('SIGTERM', stopped);
`;

// Hold the terminal pipe open even though these fixtures do not run commands.
export const desktopFixtureCommand = ['/usr/local/bin/node', '--input-type=module',
  '-e', launch] as const;
