# Model usage

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › Model usage

**Reviewing enabled models**

Open the model table → **Check choices and assistant counts** → Compare counts with visible names

## What this is

Before changing a model, an administrator may want to know which assistants use it. A saved
choice can cover one assistant or set the default for the whole silo. This package checks
the choices, counts and names needed to show that in the model table.

## Where it fits

The Web table uses these checks to read two Server replies, then compares each count with
the assistant names it can see.

These [model contracts](../README.md) run in memory. The
[Web table](../../../../apps/web/state/models/providers/table/README.md)
uses them to read two HTTP replies. Server checks who can see the information.
[Provider events](../../../events/models/providers/README.md) define the targets
and states. [Protocol JSON](../../json/README.md) checks extra fields.

```mermaid
flowchart LR
  server["Server<br/>bindings and names"] -->|HTTP replies| table["Web<br/>model table"]
  table -.-> usage["Protocol<br/>model usage"]
  usage -.-> events["Provider events<br/>targets and states"]
  usage -.-> json["Protocol JSON<br/>extra fields"]
  usage -.-> zod["Zod<br/>row checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do visible names match the count?"} -->|Yes| yesPath["Show the matching assistants"]
  decision -->|No| noPath["Treat the access check as incomplete"]
```

- Server decides who can see the information.
- A personal assistant may count towards the total without appearing in the shared list.
- When the count and visible names differ, Web knows its access check is incomplete.
- When a display name is missing, the assistant ID is kept.
- New fields on a row are accepted only when they contain valid JSON.

## What it is responsible for

- Read a model choice, its task and the number of assistants using it.
- Keep the assistant ID when the reply omits a display name.
- Accept new fields on a row only when they contain valid JSON.

## Processes it handles

An administrator opens the model table. Web checks the provider's saved
choices and the shared assistant list. The table compares each count with
the names it can see. A personal assistant may count towards the total
without appearing in that list. Web then knows its access check is incomplete.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/usage/test` at the root.
The checks need no model provider, database or running Server.

```ts
import { modelAssistantsSchema } from '@opencrane/protocol-models-usage';

const reply = modelAssistantsSchema.parse({ rows: [{ assistantId: 'guide' }] });
```

## Where to read more

See the [wire fields](README.robot.md), [source guide](src/README.md)
and [contract tests](test/README.md). [Model access](../access/README.md)
checks the grants. [Chat setup](../chat-default/README.md) checks the
position of a saved default.
