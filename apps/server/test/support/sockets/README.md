# WebSocket test helpers

Check incoming messages and connection closures in Server tests.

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

[Bridge tests](../../conversations/bridge/replay/bridge-replay.test.ts) supply validators for their own
messages. [Shutdown tests](../../process/shutdown.test.ts) check the close code when
Server receives a signal.

## How to run or test it

Use the [Server test services](../../README.md) and run from the root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/children/requests/child-summon.test.ts
nice -n 10 npm test -- apps/server/test/conversations/realtime/socket-inbox.test.ts apps/server/test/process/shutdown.test.ts
```
