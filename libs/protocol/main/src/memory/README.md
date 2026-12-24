# Memory changes

A member may save, correct or forget a fact from the Memory panel.

## What it is responsible for

Check the request and receipt for each change. The [read contracts](../../../memory/reads/README.md)
check the scope, page, fact and source messages the member sees.

## Main files

The command checks for [saving](save.ts), [correcting](correct.ts) and
[forgetting](forget.ts) a fact keep the existing command id rules. A correction
or removal must name the revision the person reviewed. Both use the same
[path check](changes.ts) for the scope and fact ids. An assistant must list
the facts it used to prepare a correction. A person cannot supply that list.
[Result checks](changes.ts) keep a hidden fact separate from a completed
removal. The [command and result types](changes.types.ts) come from these
same checks.

## How it connects

[Server](../../../../../apps/server/src/memory/README.md) checks access
before accepting a change. [Web](../../../../../apps/web/state/memory/README.md)
checks each receipt against the request. These checks make no network calls.

## How to run or test it

Run the [receipt tests](../../test/memory-changes.test.ts) from the repository root.

```sh
nice -n 10 npx vitest run libs/protocol/main/test/memory-changes.test.ts
```
