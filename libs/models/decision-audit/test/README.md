# First decision and conflict checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Decision audit](../README.md) › First decision and conflict checks

**Recording a permission decision**

Save the first outcome → **Try a conflicting outcome** → Inspect the saved record

Two outcomes for one request would leave a reviewer unsure whether the assistant had
permission. These tests save a decision, try to save another under the same request ID and
check what remains in the log. A failure could mean that a second answer was accepted, an
approval reference was lost or a malformed reason created an event.

## What it is responsible for

Verify the saved record, its approval reference and refusal of a second outcome.

## Main files

[decision-audit.test.ts](decision-audit.test.ts) also checks that a malformed
reason cannot create an event.

## How it connects

Developers run these tests against a temporary NATS server when they change how decisions
are saved.

The tests use [the writer](../src/decision-audit.ts) with a temporary NATS server.
Each case closes its event store when it finishes.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
