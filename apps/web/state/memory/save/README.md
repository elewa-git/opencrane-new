# Saving a fact

Keep a draft private until the member asks to remember it.

## What it is responsible for

Check text and audience before sending the command. Wait for an explicit
busy reply before offering a retry with the same id. Check a missing
reply by id without sending the text again.

## Main files

[The save store](memory-save.store.ts) holds the draft and its result.
[Save states](memory-save.types.ts) keep the collection and original command
together while the result is uncertain.

## How it connects

The [panel](../README.md) supplies the collection and any readable sources.
[Input checks](../memory-panel-store-input.ts) apply the text limit and
restrict preferences to personal Memory. [Requests](../requests/README.md)
checks the receipt before the form confirms the result.

## How to run or test it

[Draft examples](memory-input.spec.ts) cover byte limits, invalid characters
and who may save a preference. Run them alongside the
[panel tests](../README.md#how-to-run-or-test-it) for scope changes, retries
and recovery of a lost reply.
