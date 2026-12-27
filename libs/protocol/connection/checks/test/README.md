# Socket checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Connection messages](../../README.md) › [WebSocket checks](../README.md) › Socket checks

**Testing a live connection**

Prepare example messages → **Check requests and replies** → Find lost or unexpected fields

Clients rely on readable greetings, errors and event results to understand what happened to
a request. These examples cover a greeting in both directions, an unreadable request and the
result of checking an event. A failure could mean that unexpected fields are accepted or
that part of the original event is lost.

## What it is responsible for

Refuse unexpected fields and keep the original JSON event for the catalogue.

## Main files

[message-fields.test.ts](message-fields.test.ts) verifies JSON input across several contracts.

[checks.test.ts](checks.test.ts) covers both directions of a greeting,
an unreadable request and the result of checking an event.

## How it connects

Developers run these examples in memory, while separate Server tests check the replies sent
over an actual connection.

The [validators](../src/checks.ts) run in memory. The
[Server tests](../../../../../apps/server/test/process/startup/server.test.ts) check actual socket replies.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/connection/checks/test` at the root.
