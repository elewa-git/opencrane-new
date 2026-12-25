# Computer socket

Handle the commands Server sends over the authenticated WebSocket connection.

## What it is responsible for

Keep the resumed connection tied to one Computer. The turn runner checks permissions
and performs work. This code routes authenticated requests and delivers the replies.

## Main files

[Gate authority](gate-authority.types.ts) describes the Computer identity and the turns
covered by a verified transfer of control.
[replay.ts](replay.ts) limits pending reports and resends those that need another attempt.
[receipts.ts](receipts.ts) returns preparation, approval and file results to the right connection.
[connection.types.ts](connection.types.ts) describes the active socket and turn operations.

## How it connects

The [bridge socket](../bridge-socket.ts) authenticates the connection.
The [channel](../channel.ts) connects it to the running turns and saved reports.

## How to run or test it

Run the [socket tests](../../../test/bridge/bridge-socket.test.ts) from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/bridge/bridge-socket.test.ts
```
