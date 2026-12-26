# Server connection

Keep one connection between the running computer and Server.

## What it is responsible for

Check the identity of the connecting client and handle interruptions, acknowledgements and
transfers of control without starting duplicate work.

## Main files

- [bridge-gate-authority.ts](bridge-gate-authority.ts) checks whether the signed command applies to
  this computer.
- [bridge-gate.ts](bridge-gate.ts) stops admission during a transfer of control.
- [bridge-socket.ts](bridge-socket.ts) handles the WebSocket connection and messages.
- [frames.ts](frames.ts) names the turn, report and private preparation messages.
- [Socket operations](socket/README.md) describe the commands available on this connection.
- [channel.ts](channel.ts) connects turn execution to replayable reports.

## How it connects

The [bridge process](../bridge.ts) starts the connection. The [journal](../reports/README.md)
keeps reports until Server acknowledges them.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/bridge/bridge-socket.test.ts
```
