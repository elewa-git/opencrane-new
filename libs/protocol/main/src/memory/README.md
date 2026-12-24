# Memory replies

The Memory panel checks the facts it receives before showing private text.
A scope is the personal, group or assistant memory that the person has selected.

## What it is responsible for

Check each scope, page and detail. Keep a readable fact separate from its
sources. A member can lose access to a source conversation while retaining
access to the fact. In that case discard the reference to the conversation.

## Main files

[Read checks](reads.ts) distinguish readable content, removal notices and a
temporary wait for permissions. [Types](reads.types.ts) describe the values
available after the checks.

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
before replying. [Web](../../../../../apps/web/state/memory/README.md)
checks the reply and matches it to the current request. These checks run
in the caller and make no database or network requests.

## How to run or test it

Run the [reply tests](../../test/memory-reads.test.ts) from the repository root.

```sh
nice -n 10 node_modules/.bin/vitest run libs/protocol/main/test/memory-reads.test.ts
```
