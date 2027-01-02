/** @file Describe how to launch a Codex child in a private session. */

/** Prepare the command, pipes and restricted environment for a supplied private home and caller. */
export function privateCodexLaunch(home: string, caller: string)
{
  // Run the JavaScript wrapper with Node; the vendor executable is a native binary.
  const privilegeLauncher = '/usr/bin/setpriv';
  const wrapper = '/usr/local/bin/codex';
  return {
    command: privilegeLauncher,
    args: ['--reuid=1003', '--regid=1003', '--clear-groups', '--no-new-privs', '--',
      '/usr/local/bin/node', '--disable-sigusr1', wrapper, 'app-server', '--stdio'],
    options: {
      cwd: `${home}/work`,
      stdio: ['pipe', 'pipe', 'ignore'] as ['pipe', 'pipe', 'ignore'],
      env: {
        PATH: '/opt/python/bin:/usr/local/bin:/usr/bin:/bin',
        HOME: home,
        CODEX_HOME: `${home}/codex`,
        CODEX_SQLITE_HOME: `${home}/codex`,
        TMPDIR: `${home}/tmp`,
        PROXY_CALLER_TOKEN: caller,
      },
    },
  };
}
