# Permission route tests

Exercise browser checks without an installation or a live provider.

## What it is responsible for

Verify the selected operation, member identity and public refusal replies.

## Main files

- [permission-calls.test.ts](permission-calls.test.ts) supplies an in-memory Fastify
  app with a membership lookup and a distinct operation for each route.

## How it connects

Use [Auth](../../../auth/main/test/fixtures.ts) to issue test cookies.
[Server tests](../../../../apps/server/test/README.md) exercise the real grant operations.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
