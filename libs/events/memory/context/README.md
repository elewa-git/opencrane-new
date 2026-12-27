# Memory references for a private turn

## What this is

Validate the saved references to facts supplied during one private turn.
Each record identifies a conversation and a set of revisions. The text
of the facts stays out of the event.

## Where it fits

The [Memory event checks](../README.md) include this contract.
[Server](../../../../apps/server/src/memory/README.md) records which revisions
an assistant received. [Conversations](../../../conversations/README.md)
reads the same records when replaying a turn. The [event registry](../../main/README.md)
loads the definition and checks incoming records before replay.

```mermaid
flowchart LR
  memory["libs/memory<br/>private delivery"] -.-> context["libs/events/memory/context<br/>turn records"]
  conversations["libs/conversations<br/>replay"] -.-> context
  events["libs/events/main<br/>registry and reader"] -.-> context
  context -.-> envelope["libs/events/envelope<br/>shared fields"]
  context -.-> fields["libs/events/fields<br/>record identifiers"]
```

## What it is responsible for

- Check the recorded turn, input generation, references and action.
- Reject a record from the wrong writer or a different conversation.
- Keep additions and byte counts within the limits for that action.

## Processes it handles

1. **A turn loads a fact.** Server records the revision and size. A later
   Recall page also names the authorised call that supplied its references.
2. **Access ends.** The reader checks that a withdrawal carries a reason
   and no new facts. The caller still checks the original turn and current rights.

## How to run or test it

Run the package and registry checks from the repository root. They use
in-memory examples and need no service connection.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-memory-context
nice -n 10 npx vitest run --maxWorkers=1 tests/events/memory/test/recorded-context.test.ts
nice -n 10 npm run check:events
```

Read the identifier from the checked record. A malformed record raises an error.

```ts
import { readRecordedContext } from '@opencrane/events-memory-context';

function turnId(encoded: string)
{
  const event = readRecordedContext(encoded);
  return event.data.turnId;
}
```

## Where to read more

- [Wire examples](test/README.md) check valid actions and reject mismatched fields.
- [Source guide](src/README.md) lists the validator and reader.
- [Implementation guide](README.robot.md) gives the limits and permitted actions.
- [Memory](../../../memory/README.md) checks access before sending text.
