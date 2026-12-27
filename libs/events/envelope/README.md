# Event envelope

## What this is

Check the fields every saved change carries. The envelope tells a reader
what happened, when it happened and which stream and customer it belongs to.
The event's own validator describes the data inside that envelope.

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
nice -n 10 npx vitest run libs/events/envelope/test libs/events/main/test/event-data.test.ts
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
