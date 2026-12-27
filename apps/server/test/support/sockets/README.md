# WebSocket test helpers

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › WebSocket test helpers

**Keeping a live connection to the Server**

Open a connection to a test server → **Listen for messages and closure** → Check the content, order and closing reason

Computers and the Server exchange messages over a live connection that may close at any
moment. These helpers check each message before recording it and start listening for closure
before a test triggers one. A failure could mean that a message was malformed or out of
order, or that the connection closed with the wrong code or reason.

## What it is responsible for

Validate a message before recording it. Listen for the close event before
triggering a refusal or a shutdown so the test cannot miss an immediate reply.

## Main files

The [connection listener](first-connection.ts) resolves with the first socket accepted
by a local test server. The [inbox](socket-inbox.ts) checks a single JSON message or records a sequence
in arrival order. Use `socketMessage` to check the raw bytes and the
binary flag supplied by the socket. The [close listener](socket-close.ts) checks the code and
the reason supplied by the WebSocket.

## How it connects

Bridge tests supply checks for their own messages, while shutdown tests examine the closing
code sent when the Server is told to stop.

[Bridge tests](../../conversations/bridge/replay/bridge-replay.test.ts) supply validators for their own
messages. [Shutdown tests](../../process/shutdown.test.ts) check the close code when
Server receives a signal.

## How to run or test it

Use the [Server test services](../../README.md) and run from the root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/requests/child-summon.test.ts
nice -n 10 npm test -- apps/server/test/conversations/realtime/socket-inbox.test.ts apps/server/test/process/shutdown.test.ts
```
