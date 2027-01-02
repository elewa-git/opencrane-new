# Restoring saved setup

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Welcome state](../README.md) › Restoring saved setup

**Reading confirmed onboarding progress**

Open a welcome screen → **Fetch confirmed server progress** → Expose read-only state

Confirmed answers from the server load through this store as a read-only snapshot separate
from local edits. Each screen creates a fresh instance per visit and clears it when access
ends.

## What it is responsible for

Keep the last checked progress separate from edits. A cancelled read
cannot replace the saved answers. Report an access refusal even when
a later step has already opened so the caller can clear private data.

## Main files

[The progress store](onboarding-progress.store.ts) publishes a read-only
signal. Each screen creates a fresh store and clears it when access ends.

[The types](onboarding-progress.types.ts) describe how the caller recognises a completed read.

## How it connects

Survey, persona review and welcome chat supply their own validation checks so each reads the
fields it needs.

[Survey](../survey/README.md), [persona review](../persona/README.md)
and [chat](../chat/README.md) each supply the [Protocol check](../../../../../libs/protocol/agents/progress/README.md)
for the fields they need from [Server](../../../../server/src/onboarding/README.md).

### Business logic

- Cancelled reads leave saved answers untouched, while late access refusals still alert
  callers to clear private data.

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Progress examples](onboarding-progress.store.spec.ts) check cancellation,
clearing and refusal of a malformed answer.
