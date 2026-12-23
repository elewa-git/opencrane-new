# Event store

## What this is

Store events in NATS JetStream and read them in order.
An [event](../../../GLOSSARY.md#event) is a saved record of something that happened,
such as a message being sent. NATS JetStream, a service that stores and passes on messages, keeps this log
for one customer’s private OpenCrane installation, called a
[silo](../../../GLOSSARY.md#silo).

## Where it fits

This is one of the packages that build everything from the
[event log](../../../GLOSSARY.md#event-log-event-store).
The [back end](../../../apps/server/README.md),
[AI access library](../../models/README.md) and
[background workers](../../../apps/ops/README.md) save changes through it.
[infra/dev-stack](../../../infra/dev-stack/README.md) uses its certificate issuer
for local NATS services.
[libs/projections](../../projections/README.md) reads it to rebuild database tables.
[libs/events](../../events/README.md) supplies the rules for checking every stored record.

```mermaid
flowchart LR
  parent["libs/<br/>shared libraries"] --> store["libs/event-store<br/>builds and saves events"]
  server["apps/server<br/>back end"] -->|checks positions and saves changes| store
  models["libs/models<br/>AI access and spending"] <-->|reads saved ranges and complete summaries| store
  ops["apps/ops<br/>background workers"] -->|saves events and cancels reads on shutdown| store
  projections["libs/projections<br/>read tables"] -.->|reads the log| store
  store -->|stores the log| nats["NATS JetStream<br/>saved copies and recovery"]
  store -.->|checks event shapes| events["libs/events<br/>event definitions"]
```

## What it is responsible for

- Check events from the models service and keep each command identifier on its event.
- Build server events with the same source, keeping supplied ids and timestamps.
- Save a valid event only if the relevant history has not changed since the caller
  read it. Report a conflict when another change came first. For some changes,
  check the whole log position as well as one item's history.
- Check that saved memory facts belong to the right person or group before saving them.
- Accept hosted image scan claims and results only from the models system writer.
- Read saved ranges and recheck creation events from their recorded positions.
- Stop retrying when the caller cancels or its access time limit runs out.
  Repeat the caller's access check before saving when requested.
- Distinguish a saved change, a definite refusal and an uncertain reply. Keep earlier
  uncertainty when a later attempt is refused.
- Return the earlier result when the same request is repeated, rather than save it twice.
- Check access again before retrying a conflict at a later log position.
- Read one record, one item's history or the whole log in order. Include a conversation's
  closure from its participation stream when reading its full history.
- Check several item histories against one point in the log. A caller can use
  that point to make its next saved change conditional.
- Keep [stream summaries](../../../GLOSSARY.md#stream-summary), small sets of facts
  from an item's history, in memory. Read new events before using them and drop
  older summaries when their memory allowance is full.
- Check that the log keeps its history, disallows deletion and uses encrypted
  connections with the right credentials for each program.
- Give the setup job time to create the log on a busy NATS server. Report a
  timeout if the server does not reply within five seconds.
- Create private NATS certificates and user keys for local setup and test services.

## Processes it handles

1. **The server records a change.** It sends an event and the last position it
   read for that item. The store checks the record, then saves it or reports a
   conflict. The caller reloads and checks its decision again after a conflict.
2. **A worker catches up.** It reads events after its saved position and handles
   them in order. A worker that shuts down can stop waiting for the latest
   position. When it restarts, it continues from its saved position.
3. **A reader uses a summary.** The library adds new events before returning the
   saved facts. A reader that runs out of time refuses the call; catch-up can
   continue so the next call can use its progress. Readers can also ask for an already
   complete summary without starting another history read.
4. **Local setup creates credentials.** It makes a private certificate issuer and
   separate keys for each service that connects to NATS.

## How to run or test it

Timing tests can supply a manual clock to advance deadlines without waiting.
Tests can save an event with named fields through `appendEvent` from
`@opencrane/event-store/testing`. The calling test applies any read tables afterwards.

Tests share a helper that chooses unused listening ports outside the ranges used
by outgoing connections and the secondary dev stacks. Each fixture starts its own
NATS server and keeps its own event history. Cluster fixtures keep their ports
reserved until each server is ready to start, so other tests cannot take them
during certificate setup. Tests reuse certificates to reduce
setup time. A separate cluster test checks authenticated connections between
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

These commands run from the repository root. The test command fetches the required
tools before running the tests. The helper `wireSubject` turns an event stream
name into its NATS name:

```sh
nice -n 10 npm run typecheck -w libs/event-store/main
nice -n 10 npm test -- libs/event-store/main/test
```

```ts
import { wireSubject } from '@opencrane/event-store';

const subject = wireSubject('member-alice');
// Expect 'ev.member.alice'.
```

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): settings, exact behaviour, recovery and tests.
- [Events](../../events/README.md): the event shapes checked before saving.
- [Projections](../../projections/README.md): tables built from the saved event log.
- [Why NATS JetStream holds the event log](../../../docs/adr/0001-event-store-nats-jetstream.md).
- [Glossary](../../../GLOSSARY.md): plain meanings of shared terms.
