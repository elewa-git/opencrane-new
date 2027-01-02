# Event store

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Event Store](../README.md) › Event store

**Keeping a trusted history of changes**

Check the event and history → **Save the joining event** → Report the result

## What this is

When someone accepts an invitation, OpenCrane needs a lasting record that they joined. The
People code checks the invitation, then asks the event store to save the joining event. The
event store keeps events in order inside one customer's private installation, so other parts
of the system can read the same history and agree on what happened.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>member requests"] -.->|saves and reads events| store["libs/event-store/main<br/>ordered event history"]
  ops["apps/ops<br/>installation and workers"] -.->|saves and reads events| store
  server -.->|opens connection| connection["libs/event-store/nats/connection<br/>NATS connections"]
  ops -.->|opens connections| connection
  ops -.->|prepares credentials| identity["libs/event-store/nats/identity<br/>NATS identities"]
  projections["libs/projections<br/>read tables"] -.->|reads events in order| store
  identity -.->|sign NATS peers at setup| issuer["Service certificates"]
  store -.-> receipts["Write receipts"]
  store -.-> events["libs/events/main<br/>record checks"]
  store -->|reads and saves changes| nats["NATS JetStream<br/>authoritative event log"]
```

### Business logic

- A change is saved only if the relevant history still matches what the caller read.
- An uncertain reply stays uncertain even if a later attempt is refused, and repeating the
  same request returns the earlier result.
- Memory facts must belong to the right person or group, and only the models system writer
  may save hosted image scan claims and results.

<details>
<summary>Technical details</summary>

Store events in NATS JetStream and read them in order.
An [event](../../../GLOSSARY.md#event) is a saved record of something that happened,
such as a message being sent. NATS JetStream, a service that stores and passes on messages, keeps this log
for one customer’s private OpenCrane installation, called a
[silo](../../../GLOSSARY.md#silo).

[Event Store](../README.md) belongs to the [Record domain](../../../docs/architecture/areas.md#record).
This package saves and reads events through NATS JetStream.
[Server](../../../apps/server/src/main.ts) opens a connection for requests with the
[NATS connection library](../nats/connection/README.md).
When someone accepts an invitation, [People](../../people/invitations/src/join.ts)
checks the invitation and asks Event Store to save `member.joined`.
[Events](../../events/main/README.md) checks the record. The
[JetStream adapter](src/jetstream.ts) saves it only if the history still
matches the caller’s checks. The [receipt values](../receipts/README.md)
tell callers whether they can rely on the result.

[Ops](../../../apps/ops/src/worker.ts) opens its own connections for
background work. [Projections](../../projections/main/src/runner.ts) can
rebuild the database tables by reading the saved events in order.
The local stack and installer use the [NATS identity library](../nats/identity/README.md)
to choose NATS identities.
[Secrets](../../secrets/certificates/README.md) prepares the signing requests.
[Ops](../../../apps/ops/src/provisioning/openssl.ts) runs OpenSSL during setup.

</details>

## What it is responsible for

- Check events from the models service and keep each command identifier on its event.
- Save a valid event only if the relevant history has not changed since the caller
  read it. Report a conflict when another change came first. For some changes,
  check the whole log position as well as one item's history.
- Check that saved memory facts belong to the right person or group before saving them.
- Accept hosted image scan claims and results only from the models system writer.
- Read saved ranges and single events at their recorded positions.
- Stop retrying when the caller cancels or its access time limit runs out.
  Keep the cancellation reason for diagnosis even if it cannot be read as text.
  Repeat the caller's access check before saving when requested.
- Distinguish a saved change, a definite refusal and an uncertain reply. Keep earlier
  uncertainty when a later attempt is refused.
- Return the earlier result when the same request is repeated, rather than save it twice.
- Read one record, one item's history or the whole log in order. Include a conversation's
  closure from its participation stream when reading its full history.
- Check that the log keeps its history and disallows deletion.
- Give the setup job time to create the log on a busy NATS server. Report a
  timeout if the server does not reply within five seconds.

Nearby libraries handle the related tasks.

- [Event writing](../commands/README.md) builds server events with the same source,
  keeping supplied ids and timestamps. It checks access again before retrying a
  conflict at a later log position.
- [Single event reads](../reads/positions/README.md) returns one known or first event,
  so a caller can recheck a creation event from its recorded position.
- [History summaries](../reads/summary/README.md) keeps
  [stream summaries](../../../GLOSSARY.md#stream-summary), small sets of facts
  from an item's history, in memory. It reads new events before using them and drops
  older summaries when their memory allowance is full. It also checks several item
  histories against one point in the log. A caller can use that point to make its
  next saved change conditional.
- [NATS connection](../nats/connection/README.md) supports encrypted connections
  with the right credentials for each program.
- [NATS identity](../nats/identity/README.md) helps create private NATS certificates
  and user keys for local setup and test services.

## Processes it handles

1. **The server records a change.** It sends an event and the last position it
   read for that item. The store checks the record, then saves it or reports a
   conflict. The caller reloads and checks its decision again after a conflict.
2. **A worker catches up.** It reads events after its saved position and handles
   them in order. A worker that shuts down can stop waiting for the latest
   position. When it restarts, it continues from its saved position.
3. **A reader uses a summary.** The [summary library](../reads/summary/README.md) adds
   new events before returning the saved facts. A reader that runs out of time refuses
   the call. Catch-up can continue so the next call can use its progress. Readers can
   also ask for an already complete summary without starting another history read.
4. **Local setup creates credentials.** It uses the
   [identity library](../nats/identity/README.md) to prepare a private certificate issuer
   and separate keys for each service that connects to NATS.

## How to run or test it

This package has no local tests. Integration tests cover its
[writes](../../../tests/integration/event-store/writes/README.md), [recovery](../../../tests/integration/event-store/recovery/README.md)
and [clusters](../../../tests/integration/event-store/cluster/README.md).

Only the [local test server](../../../tests/fixtures/nats-network/README.md) uses the [separate Budget role](../nats/identity/src/budget-role.ts).
The command user takes backups. Only Budget saves spending changes.
Only the operator creates or restores the log. Each user gets private replies.

The [write tests](../../../tests/integration/event-store/writes/test/append-outcomes.test.ts) cover retries and conflicts.
Timing tests can supply a manual clock to advance deadlines without waiting.
Tests can save an event with named fields through `appendEvent` from the
[broker fixture](../../../tests/fixtures/nats-broker/README.md),
`@opencrane/nats-broker-fixture`. The calling test applies any read tables afterwards.

Tests share a helper from the [network fixture](../../../tests/fixtures/nats-network/README.md)
that chooses unused listening ports outside the ranges used
by outgoing connections and the secondary dev stacks. Each fixture starts its own
NATS server and keeps its own event history.
[Cluster fixtures](../../../tests/fixtures/nats-cluster/README.md) keep their ports
reserved until each server is ready to start, so other tests cannot take them
during certificate setup. Tests reuse certificates to reduce
setup time. A separate [cluster test](../../../tests/integration/event-store/cluster/README.md) checks authenticated connections between
three NATS servers, conditional writes and rebuilding a PostgreSQL read table.
It checks each server’s routes until every required connection is present,
then waits for a named JetStream metadata leader and current peers with storage
statistics. It waits for three current event copies before checking which connections and
writes the cluster refuses. If routes stay missing, it reports the routes it saw
and the full list it needed. A timed-out monitoring request retries within the
same time limit. If metadata stays unready, the error includes both the queried
server's report and the leader's report, with their names.
Another test stops the server leading
the saved event log, checks that the other two can still save changes, then starts
the same server with its original files. It compares saved records, their order
and the returning server’s copy.
A further test stops two servers. The remaining server must refuse writes and
cannot pass the check for three current copies. After both servers return with
their original files, the test repeats requests whose result was uncertain,
keeping each request’s original id. It checks each returning server’s stored copy.
A lost reply must not save a second event.

The operator backup tests restore native event bytes on a fresh NATS server.
They also check that every required computer home is saved in one encrypted set.
They compare saved event identities and positions, check private file permissions,
and confirm that a repeated command still returns its earlier result. Restore tests
also check that existing streams survive refusals and that uncertain transfers are
never erased or retried automatically.

These commands run from the repository root. Install the NATS binary first with
[`sh scripts/fetch-nats.sh`](../../../scripts/fetch-nats.sh). The test command covers
the whole event store domain and its fixtures. The helper `wireSubject` turns an event
stream name into its NATS name.

```sh
nice -n 10 npm run typecheck -w libs/event-store/main
nice -n 10 npx vitest run libs/event-store tests/integration/event-store tests/fixtures/nats-broker tests/fixtures/nats-network tests/fixtures/nats-cluster
```

```ts
import { wireSubject } from '@opencrane/event-store/contract';

const subject = wireSubject('member-alice');
// Expect 'ev.member.alice'.
```

## Where to read more

- [Implementation](src/README.md), [Event Store libraries](../README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): settings, exact behaviour, recovery and tests.
- [Events](../../events/README.md): the event shapes checked before saving.
- [Projections](../../projections/README.md): tables built from the saved event log.
- [Why NATS JetStream holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../../GLOSSARY.md): plain meanings of shared terms.
