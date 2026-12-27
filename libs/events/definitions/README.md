# Event definitions

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Event definitions

**Defining events for the catalogue**

Describe domain event with example → **Collect definitions in event registry** → Validate writes in Event Store

## What this is

Each domain event needs a name, stream, description, data check and working example, such as
a message naming its conversation, author and text. This package pairs every check with its
example so TypeScript compares their shapes while domains avoid loading one another's
examples. Building a definition opens no connection, registers nothing and saves nothing.

## Where it fits

This [Events](../README.md) package helps each domain describe what it records.
[Envelope](../envelope/README.md) uses the shared record type for readers that
have yet to select a specific event. The [registry](../main/src/registry.ts) collects these descriptions.
[Event Store](../../event-store/README.md) uses them to check changes before writing
to NATS JetStream, the event log. Building a definition opens no connection.

```mermaid
flowchart LR
  budgets["Budget events<br/>spending changes"] -.-> definitions["Definitions<br/>typed examples"]
  registry["Registry<br/>all event kinds"] -.-> budgets
  registry -.-> definitions
  envelope["Envelope<br/>saved fields"] -.-> definitions
  store["Event Store<br/>checked writes"] -.-> registry
  store -->|saves changes| log["NATS JetStream<br/>event log"]
```

### Business logic

- TypeScript checks the fields of each example, while registry tests run the data check to
  catch errors that only show up at runtime.

## What it is responsible for

- Limit event inputs to records of plain values, nested records and lists.
- Provide a [sample digest](src/example.ts) for catalogue examples.
- Give each event a name, a stream and a description.
- Keep the data check and the example together so TypeScript can compare their shapes.
- Let a domain define a record without loading every other domain's examples.

## Processes it handles

When a [budget changes](../budgets/records/src/budget-events.ts), the definition explains
what the event means. TypeScript checks the example's fields. The
[registry tests](../../../tests/events/registry/test/generated-examples.test.ts) also run the data check
to catch errors that only show up at runtime.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-definitions
nice -n 10 npx vitest run libs/events/definitions/test
nice -n 10 npx vitest run tests/events/registry/test/generated-examples.test.ts
```

This example shows a description of a new record. Defining it does not add
it to the registry or save anything.

```ts
import { z } from 'zod';
import { event } from '@opencrane/events-definitions';

const fields = z.object({ title: z.string() });
const example = { title: 'Project notes' };
const saved = event('note.saved', 'note', 'A member saved a note.', fields, example);
```

## Where to read more

- [Builder contract](README.robot.md) explains which checks happen at each step.
- [Source guide](src/README.md) links to the builder and its consumers.
- [Event catalogue](../../../docs/architecture/events.md) lists the saved changes and their effects.
