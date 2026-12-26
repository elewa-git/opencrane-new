# WebSocket test helpers

Check incoming messages and connection closures in Server tests.

## What it is responsible for

Validate a message before recording it. Listen for the close event before
triggering a refusal or a shutdown so the test cannot miss an immediate reply.

## Main files

The [inbox](socket-inbox.ts) checks a single JSON message or records a sequence
in arrival order. The [close listener](socket-close.ts) checks the code and
the reason supplied by the WebSocket.

## How it connects

[Bridge tests](../../bridge-replay.test.ts) supply validators for their own
messages. [Shutdown tests](../../process/shutdown.test.ts) check the close code when
Server receives a signal.

## How to run or test it

From the root with NATS available, run

```sh
nice -n 10 npm test -- apps/server/test/conversations/realtime/socket-inbox.test.ts apps/server/test/process/shutdown.test.ts
```
