# Assistant records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Agent event checks](../README.md) › Assistant records

**Setting up and updating assistants**

Draft an assistant change → **Check owner, grants and settings** → Save or replay the record

## What this is

An administrator can create a shared assistant for a team and give it access to chosen
models and tool servers from the start. A personal assistant belongs to one member. These
checks make sure the saved records say who owns the assistant, what access it was given and
which settings changed. The calling application still checks who may create assistants and
grant access.

## Where it fits

Within [Events](../../README.md), the [registry](../../main/src/registry.ts)
uses these checks to read creation and settings changes. The
[shared assistant commands](../../../agents/shared/README.md) check the
initial grants before a change is saved. [Budget choices](../../../budgets/choices/README.md)
reads the same records when deciding which assistants can receive a limit.
The [conversation response checks](../../../protocol/conversations/main/README.md)
use the same two assistant kinds. A [session reader](../../../conversations/admission/main/src/admission.ts)
uses just the kind, owner and paying group. All checks run in memory.

```mermaid
flowchart LR
  registry["Event registry"] -.-> assistant["Assistant records"]
  commands["Shared assistant commands"] -.-> assistant
  budgets["Budget choices"] -.-> assistant
  assistant -.-> fields["Event fields"]
  assistant -.-> model["Model identifiers"]
  protocol["Conversation responses"] -.-> assistant
  sessions["Sessions<br/>owner and payer"] -.-> assistant
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the grant for a model?"} -->|Yes| yesPath["Check the provider's model name"]
  decision -->|No| noPath["Check the stricter tool server identifier"]
```

- Older session records remain readable without the fields that a new creation record must
  supply.

## What it is responsible for

- Check who owns the assistant and which group pays for it, if specified.
- Check the name and each initial grant in a creation record.
- Read an older session without requiring fields that only a new record must supply.
- Check who changed the settings, which fields changed and any new active flag.

## Processes it handles

When an administrator creates a shared assistant, a model identifier may
contain a dot. Use the [provider check](../../models/providers/src/ids.ts)
for this name. A tool server needs a record identifier with stricter rules.
The grant check applies the rule for the specified resource. The caller
still checks who may create the assistant and grant access.

## How to run or test it

Use the check for the event type that the caller has already identified.

```ts
import { assistantCreatedDataSchema } from '@opencrane/events-agents';

const created = assistantCreatedDataSchema.parse(event.data);
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-agents
nice -n 10 npx vitest run --maxWorkers=1 libs/events/agents/main/test
```

## Where to read more

See the [saved fields](README.robot.md), [source guide](src/README.md),
[test guide](test/README.md) and [event catalogue](../../../../docs/architecture/events.md).
