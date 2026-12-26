# Restoring saved setup

Read the answers that Server has confirmed for this visit.

## What it is responsible for

Keep the last checked progress separate from edits. A cancelled read
cannot replace the saved answers. Report an access refusal even when
a later step has already opened so the caller can clear private data.

## Main files

[The progress store](onboarding-progress.store.ts) publishes a read-only
signal. Each screen creates a fresh store and clears it when access ends.

[The types](onboarding-progress.types.ts) describe how the caller recognises a completed read.

## How it connects

[Survey](../survey/README.md), [persona review](../persona/README.md)
and [chat](../chat/README.md) each supply the [Protocol check](../../../../../libs/protocol/agents/onboarding/README.md)
for the fields they need from [Server](../../../../server/src/onboarding/README.md).

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Progress examples](onboarding-progress.store.spec.ts) check cancellation,
clearing and refusal of a malformed answer.
