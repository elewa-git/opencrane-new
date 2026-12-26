# Onboarding progress and writes

Find the last step a member finished, including the revision they approved and any welcome
answer still waiting for confirmation.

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

[Server](../../../../../../apps/server/src/onboarding/README.md) and the [welcome
code](../../welcome/README.md) read the same personal stream. The [event
store](../../../../../event-store/README.md) keeps the saved changes in NATS JetStream. Server
supplies the current member and the keys for the same silo.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
