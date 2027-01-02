# Reviewed removal examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Member removal request](../README.md) › Reviewed removal examples

**Removing a member from an organisation**

Review a departure → **Test example removal requests** → Let People check access and review

After a departure review, the member page should send only the details that People expects.
These tests try valid requests alongside malformed revisions, unsafe positions and bodies
that name an extra target. A failure could mean that a bad request gets through, or that the
shared type no longer matches a valid command.

## What it is responsible for

Reject malformed revisions, unsafe positions and any extra target in the request body.

## Main files

[Request examples](member-removal.test.ts) also compare the exported type with a valid command.

## How it connects

The tests call the request check directly, so Server does not need to be running.

Vitest exercises the [request check](../src/member-removal.ts) without starting Server.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/people/removal/test` at the root.
