# Shared assistant reply examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Shared assistant messages](../README.md) › Shared assistant reply examples

**Sharing an assistant with a team**

Supply sample assistant rows → **Check the fields for each screen** → Confirm what each reader sees

Members and administrators should each see the right details about a shared assistant. These
tests check session choices, earlier saved grants and status replies that cover both the
directory and permissions. A failure could mean that grant details reach a member, older
grants cannot be read or part of a status is missing.

## What it is responsible for

Check that a session excludes grant details, that an administrator can read
earlier saved grants and that a status reply includes both updates.

## Main files

[Shared assistant examples](shared-assistants.test.ts) exercise the package’s public checks.

## How it connects

Developers run these examples against the shared assistant checks without starting a browser
or a server.

The tests supply decoded rows to [the validators](../src/README.md)
without starting a browser or a server.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/shared/test` at the root.
