export const desktopFixtureCommand = ['/bin/sh', '-c',
  'chown 1002:1002 /home/desktop; exec setpriv --no-new-privs ' +
  'node --experimental-strip-types /app/src/desktop.ts'];
