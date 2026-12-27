# Desktop view examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Computer events](../../README.md) › [Desktop viewing events](../README.md) › Desktop view examples

**Watching an assistant's desktop**

Choose example records → **Try sessions and refusals** → Check expiry and reasons

A member's viewing history is useful only if attempts, active sessions and stops stay
distinct. These examples try a view with a clear time zone, a stop after access changes and
a failure before any conversation is known. A failing test would mean that a valid view
could be rejected, or that the history could confuse a refusal with a session that really
opened.

## What it is responsible for

Test the expiry, Computer generation and reason for stopping or refusing a view.

## Main files

[View examples](views.test.ts) include a view with an explicit time zone,
a stop after access changes and a failure before a conversation is known.

## How it connects

The [view validators](../src/views.ts) run in memory.
[Registry tests](../../../../../tests/events/contracts/test/registry.test.ts) check the complete list of reasons.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
