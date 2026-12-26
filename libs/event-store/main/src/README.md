# Event storage implementation

When two callers save a change, both need to know what the log actually accepted. This code reads
and writes the ordered record for one OpenCrane installation.

## What it is responsible for

Append events to NATS JetStream, distinguish a confirmed write from an uncertain result and read
records by position.

## Main files

- [`model-event.ts`](model-event.ts) validates events from the models service.
- [`contract.ts`](contract.ts) sets out the operations available to callers.
- [Budget access](budget-role.ts) gives the test server separate users for ordinary
  commands, spending changes and restoring a backup. Installations keep their existing settings.
- [`certificates.ts`](certificates.ts) chooses NATS identities and checks public keys. [Secrets](../../../secrets/certificates/README.md)
  signs each certificate with the caller's private authority.
- [`jetstream.ts`](jetstream.ts) implements storage using JetStream.
- [`append-checked-state.ts`](append-checked-state.ts) uses the [receipt status](../../receipts/README.md)
  to recheck state before retrying a conflict.
- [`append-result.ts`](append-result.ts) describes outcomes callers can handle after a write.
- [`event-history.ts`](event-history.ts) reads existing streams and includes conversation closure.
- [`read-event-at.ts`](read-event-at.ts) retrieves an event at a known position.

## How it connects

The [event definitions](../../../events/README.md) specify what a valid change contains. The [read
tables](../../../projections/README.md) rebuild queryable state from this log.

See the [event-store guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/event-store/main
```
