# NATS connection and clock

[NATS connection and clock](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/event-store-nats-connection/clock` | [src/clock.ts](src/clock.ts) |
| `@opencrane/event-store-nats-connection` | [src/nats-connection.ts](src/nats-connection.ts) |

## Contract

- `connectNats` requires TLS before opening a connection, and `isEventStoreUnavailable`
  classifies transport outages for callers such as directory read-failure handling.
- `systemClock` wraps promise timers for monotonic time and cancellation, and callers can
  supply a custom `Clock` to control sleeps and deadlines.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/event-store/nats/connection
nice -n 10 npx vitest run libs/event-store/nats/connection/test
```
