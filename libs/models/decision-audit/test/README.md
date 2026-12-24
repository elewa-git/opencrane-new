# First decision and conflict checks

Check what remains in the silo log when two outcomes use the same request ID.

## What it is responsible for

Verify the saved record, its approval reference and refusal of a second outcome.

## Main files

[decision-audit.test.ts](decision-audit.test.ts) also checks that a malformed
reason cannot create an event.

## How it connects

The tests use [the writer](../src/decision-audit.ts) with a temporary NATS server.
Each case closes its event store when it finishes.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
