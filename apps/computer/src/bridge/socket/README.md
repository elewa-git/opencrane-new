# Computer socket

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Server connection](../README.md) › Computer socket

**Getting a reply from an assistant**

The connection is authenticated → **Server's commands are routed** → Running turns act and replies return

Once Server has a trusted connection to a computer, its commands still need to reach the
right piece of work. This code passes each request along and returns the answer on the
correct connection. For example, an approval result goes back to the connection waiting for
it.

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

The bridge socket authenticates the connection, then the channel links these commands to
running turns and saved reports.

The [bridge socket](../bridge-socket.ts) authenticates the connection.
The [channel](../channel.ts) connects it to the running turns and saved reports.

### Business logic

- A resumed connection stays tied to one computer.
- Pending reports are limited, and those needing another attempt are sent again.

## How to run or test it

Run the [socket tests](../../../test/bridge/bridge-socket.test.ts) from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/bridge/bridge-socket.test.ts
```
