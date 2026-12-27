# Model usage

## What this is

Check model choices and assistant counts for the enabled model table.
A saved choice can apply to one assistant or set the default for the silo.
The model table needs both the count and the names it may show.

## Where it fits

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
