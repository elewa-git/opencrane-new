# Facts recorded for an assistant

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Memory](../README.md) › Facts recorded for an assistant

**Checking facts an assistant received**

Rebuild the list of facts received → **Check their revisions still hold** → Tell the caller the result

## What this is

Suppose an assistant saved a delivery note based on an address that a member later
corrected. The note may now be wrong too. This package checks which versions of facts an
assistant received and whether they, and the facts behind them, are still usable.

## Where it fits

Conversations uses it to rebuild the list of facts given to a turn. Models checks those
facts again before another call, Recall checks them while reading, and the nightly worker
checks saved events before choosing facts.

[Conversations](../../conversations/main/README.md) rebuilds the list of
facts supplied to a turn. [Models](../../models/main/README.md) checks those
facts again before another call. [Recall](../recall/README.md) uses the same
checks when it reads from PostgreSQL. The [nightly worker](../../../apps/ops/README.md)
checks saved events before choosing facts for a night.

```mermaid
flowchart LR
  chat["libs/conversations<br/>turn history"] -.-> facts["libs/memory/recorded-facts<br/>revision checks"]
  models["libs/models<br/>next call"] -.-> facts
  recall["libs/memory/recall<br/>facts on a page"] -.-> facts
  ops["apps/ops<br/>nightly checks"] -.-> facts
  facts -.-> events["libs/events<br/>saved facts and turns"]
  facts -.-> rows["libs/projections<br/>revision rules"]
```

The caller supplies events or a lookup for the projected rows. This package
opens no connections. It neither decrypts a fact nor grants access to it.

### Business logic

```mermaid
flowchart TD
  decision{"Do all supporting revisions hold?"} -->|Yes| yesPath["Continue to access checks"]
  decision -->|No| noPath["Stop using the fact"]
```

- A fact fails if it or any supporting revision was replaced, forgotten or has expired.
- References that lead back to the same fact are rejected.
- Repeated copies of an event change nothing, while a copy with different contents fails.
- A change of identity or a second use of the same recorded tool call is rejected.
- Passing these checks grants no access, so callers must still check keys and permission,
  and replay never restores permission for a model call.

## What it is responsible for

- Rebuild the references and limits recorded for one turn and Computer.
- Reject a change of identity or a second use of the same recorded tool call.
- Follow every supporting revision. Stop if one was replaced, forgotten or
  expired, or if the references lead back to the same fact.

## Processes it handles

1. **A member corrects a fact.** The caller checks the latest revision
   against the one supplied to the assistant. A later fact based on the old
   revision also fails that check.
2. **A worker replays a turn.** Repeated copies of the same event leave the
   state unchanged. A copy with different contents fails. Replay never
   restores permission for a model call.

## How to run or test it

Run from the repository root. The integration tests need the
[Server test services](../main/README.robot.md#tests).

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-recorded-facts
nice -n 10 npx vitest run --maxWorkers=1 libs/memory/recorded-facts/test
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/recall/recall-references.test.ts
```

An empty history cannot support a reference. This example checks events
alone. A caller delivering fact text must also check the key and permission.

```ts
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { eventOnly } from '@opencrane/memory-recorded-facts/memory-lineage.types';

const reference = { scopeId: 'notes', memoryId: 'address', revision: 1 };
const history = memoryReferences([], 'example', reference.scopeId, eventOnly);
const status = history.current(reference);
```

## Where to read more

- [Memory](../README.md) explains how readers and writers use these checks.
- [Source guide](src/README.md) names the two readers.
- [Implementation guide](README.robot.md) lists inputs, limits and failures.
