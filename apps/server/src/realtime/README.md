# Browser WebSocket connections

Send a signed-in browser the updates that its current session may receive.

## What it is responsible for

Check the browser origin and session before accepting a WebSocket.
Route subscription requests to the matching service. Check admin access
again before each directory update. Close a connection if it falls behind
or its session expires.

## Main files

- [WebSocket server](websocket.ts) accepts upgrades, checks each message
  and detects connections that stop responding.
- [Member updates](realtime.ts) send ordered directory changes and stop
  delivery when the subscription loses access.
- [Subscription settings](realtime.types.ts) describe the event store,
  member feed, permissions, clock and optional conversation service.
- [Socket limits](socket-limits.ts) define the queue limit, default heartbeat
  interval and close codes used on browser connections.

## How it connects

[Server startup](../main.ts) supplies the HTTP listener and the sign-in settings.
[Chat](../chat/live/README.md) handles conversation subscriptions. The
[member directory](../members/README.md) and the live feed read the same
projection. [Shutdown](../runtime/README.md) closes open sockets before Server exits.

## How to run or test it

With the [test services](../../test/README.md) available, run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/websocket-auth.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/realtime-guards.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/realtime.test.ts -t 'heartbeats'
```
