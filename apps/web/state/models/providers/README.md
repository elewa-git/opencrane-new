# Which models a connection enables

Owners and admins can check who can use each model. A person and the shared
assistant both need access before they can use a model together.

## What it is responsible for

- Match enabled models to providers, tasks and current grants.
- Show which shared assistants use a model without their own grant.
- Treat an incomplete check as missing information. Never guess a name.

## Main files

The [table store](model-table.store.ts) reads the grants for each model,
the model assignments for each provider and the list of shared assistants.
The [check results](model-table.types.ts) distinguish a missing list
from one that was read successfully and has no entries.
The [provider types](provider.types.ts) describe connections and task choices.

## How it connects

The [model table](../../../src/app/features/models/providers/model-table.component.ts) supplies the
enabled connections and the registry for this visit.
[Protocol](../../../../../libs/protocol/main/src/providers/README.md) checks
the replies from [Server](../../../../server/README.md). A refusal stops the
other reads and clears protected information. Closing the access editor
checks just the model that the person was editing.

## How to run or test it

The table and its requests use the same selection. A model appears once
in registry order when an OpenAI connection enables it. A failed assignment
check leaves the assistant warning unavailable. The grant list can still load.

The [table tests](../../../src/app/features/models/providers/model-table.component.spec.ts) check
incomplete results, refusals during refresh and the return to the selected row.
Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/models/providers/model-table.component.spec.ts'
```
