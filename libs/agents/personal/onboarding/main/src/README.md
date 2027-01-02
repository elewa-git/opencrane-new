# Onboarding progress and writes

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Agents](../../../../README.md) › [Personal agents](../../../README.md) › [Personal onboarding](../../README.md) › [Onboarding progress and writes](../README.md) › Source

**Joining an organisation**

Check the current progress → **Save one change** → Match it to the request

A returning member should continue from the right place, with their earlier answers intact.
This code rebuilds their progress from saved changes, including the instructions they
approved and any welcome answer awaiting confirmation. It also reads back each new change
before confirming it.

## What it is responsible for

Save each change against the checked stream position. Read the latest survey
generation and its command references. Keep private text encrypted until an authorised
reader asks to open a specific answer or revision.

## Main files

- [refusals.ts](refusals.ts) separates a conflict from a save that needs confirmation.
- [append.ts](append.ts) saves one event and reads back the exact command before confirmation.
- [history.ts](history.ts) rebuilds progress, reads receipts and opens protected text.
- [history.types.ts](history.types.ts) explains how a saved approval identifies a revision.
- [options.types.ts](options.types.ts) describes the inputs for an authorised read and the persona reader.

## How it connects

Server and the welcome code use the result to decide the member's next step.

[Server](../../../../../../apps/server/src/onboarding/README.md) and the [welcome
code](../../welcome/README.md) read the same personal stream. The [event
store](../../../../../event-store/README.md) keeps the saved changes in NATS JetStream. Server
supplies the current member and the keys for the same silo.

### Business logic

```mermaid
flowchart TD
  decision{"Can the exact saved request be read back?"} -->|Yes| yesPath["Confirm the change"]
  decision -->|No| noPath["Report that the result is unknown"]
```

- A receipt confirms a change only when the saved request is the same one the member sent.
- Retrying the same saved request returns the same result, while using its id for a
  different request causes a conflict.
- A conflict is reported separately from a save that still needs confirmation.
- A save with no confirmation may have an unknown result, so it is not reported as rejected.
- Private answers and instructions stay encrypted in the member's saved progress until an
  authorised reader asks for a specific one.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
