# Computer connections

Connect Server to the Computer that runs the assistant and recover after a restart.

## What it is responsible for

Check that the assistant still has the same Computer before opening a socket.
Resume reports at the last saved position. During a transfer of control, wait
until the Computer confirms which turns stopped and which tools are quiet.

## Main files

[Startup](start.ts) finds the Computers to reconnect.
[Opening](bridge-opening.ts) stops a stale request before it can take over a socket.
[Connection types](../reports/reports.types.ts) describe the Computer and the limits on its wake.
[Recovery](bridge-resume.ts) catches up with saved reports.
[Control](bridge-control.ts) checks the Computer’s signed responses.
[Deadlines](bridge-deadline.ts) stop a transfer that waited too long.

## How it connects

The [chat bridge](../bridge.ts) owns each live connection. The
[viewing package](../../../../../libs/computers/viewing/README.md) records
whether a person may take control.
[Pausing](../../../../../libs/computers/control/pausing/README.md) checks the
supervisor's reply before recording that work stopped. A lost socket alone grants no permission.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control/bridge
nice -n 10 npx vitest run apps/server/test/conversations/bridge/bridge-opening.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/bridge/access/bridge-deadline.test.ts
```
