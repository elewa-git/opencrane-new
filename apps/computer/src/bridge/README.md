# Server connection

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Server connection

**Getting a reply from an assistant**

The computer starts its bridge process → **Server and the computer share one connection** → Accepted work reaches the turn runner

An assistant's computer needs a dependable line to Server, even when the network drops
halfway through a reply. This code keeps one connection open, checks who is connecting and
carries on after an interruption without starting the same work twice.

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

The bridge process starts the connection, and the journal keeps each report until Server
acknowledges it.

The [bridge process](../bridge.ts) starts the connection. The [journal](../reports/README.md)
keeps reports until Server acknowledges them.

### Business logic

```mermaid
flowchart TD
  decision{"Does the signed command apply to this computer?"} -->|Yes| yesPath["Continue to the next check"]
  decision -->|No| noPath["Refuse the command"]
```

- A signed command must apply to this computer before it is accepted.
- New work is not accepted while control is being transferred.
- Reports without an acknowledgement can be replayed.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/bridge/bridge-socket.test.ts
```
