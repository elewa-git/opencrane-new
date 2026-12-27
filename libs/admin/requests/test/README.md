# Permission route tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Administration](../../README.md) › [Permission routes](../README.md) › Permission route tests

**Checking permission requests**

Create test cookies → **Call routes in memory** → Check operation, member and refusals

A mistake in the browser checks could send a request to the wrong operation or attach the
wrong member. These tests call the routes in memory, without an installation or live
provider, and give each route its own operation so a mix-up is visible. They check the
selected operation, the member's identity and the public reply when access is refused.

## What it is responsible for

Verify the selected operation, member identity and public refusal replies.

## Main files

- [permission-calls.test.ts](permission-calls.test.ts) supplies an in-memory Fastify
  app with a membership lookup and a distinct operation for each route.

## How it connects

Use [Auth](../../../../tests/fixtures/auth/test/fixtures.ts) to issue test cookies.
[Server tests](../../../../apps/server/test/README.md) exercise the real grant operations.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
