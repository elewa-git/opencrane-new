# Event envelope

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Event envelope

**Recording changes in OpenCrane**

Make a change → **Check its shared details** → Read its specific data

## What this is

When a member sends a message, a worker may need to find and process that change later.
Every saved change therefore carries common details, much like the outside of an envelope.
They tell a reader what happened, when, and which customer and stream it belongs to.

## Where it fits

The [Events domain](../README.md) shares these rules between writers and readers.
[Event Store](../../event-store/main/README.md) saves and reads records in NATS
JetStream. The [catalogue parser](../main/src/parse.ts) selects the data validator
for the event name. A reader that already knows the expected data can use this
package alone. The [event definition](../definitions/README.md) describes which
fields a reader can use before it selects a specific event type. All checks
run in memory and open no connections.

```mermaid
flowchart LR
  store["Event Store<br/>save and replay"] -->|reads and writes| log["NATS JetStream<br/>saved records"]
  store -.-> parse["Events<br/>look up the event validator"]
  parse -.-> envelope["Envelope<br/>shared record checks"]
  envelope -.-> fields["Fields<br/>request references"]
  envelope -.-> definitions["Definitions<br/>saved data type"]
  worker["Ops<br/>process a saved change"] -.-> envelope
  server["Server<br/>read a command result"] -.-> envelope
```

### Business logic

- Every record needs a valid id, type, source, time, subject and silo, which identifies the
  customer's installation.
- Details about the person or process behind a change are optional, but are checked when
  present.
- A source or a person's name alone grants no access, because Authz makes that decision.

## What it is responsible for

- Check the id, type, source, time, subject and silo of a [record](src/envelope.types.ts).
- Check optional details about the person or process that caused the change.
- Check the source, role and worker id together when a reader expects a Models record.
- Verify the order of earlier Computer reports included with a new report.
- Let a reader [check saved fields](src/fields.ts) with the schema it supplies.

## Processes it handles

A member sends a message. The event records the conversation and turn
identifiers so a worker can find related records when replaying the stream.
The worker checks the shared fields and the saved message data before using
them. Authorisation still belongs to [Authz](../../authz/README.md).
A Computer report names the bridge as its source and the assistant as its actor.
An event source or a person's name alone grants no access.

## How to run or test it

Run these commands from the root without starting a silo.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-envelope
nice -n 10 npx vitest run libs/events/envelope/test
```

For example, check the identifiers that link a record to a conversation.

```ts
import { correlationIdsSchema } from '@opencrane/events-envelope';

const related = correlationIdsSchema.parse({ conversation: 'support' });
```

## Where to read more

See the [record format](README.robot.md), [source guide](src/README.md)
and [validation examples](test/README.md). The
[event catalogue](../../../docs/architecture/events.md) explains which records
trigger each action.
