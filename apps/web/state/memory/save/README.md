# Saving a fact

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Memory requests and saved facts](../README.md) › Saving a fact

**Adding to Memory**

Write a draft → **Ask to remember it** → See the saved fact

A member might want an assistant to remember a preference or a useful detail. The website
keeps the draft private until they choose to save it. It checks the wording and audience
before anything is sent.

## What it is responsible for

Check text and audience before sending the command. Wait for an explicit
busy reply before offering a retry with the same id. Check a missing
reply by id without sending the text again.

## Main files

[The save store](memory-save.store.ts) holds the draft and its result.
[Save states](memory-save.types.ts) keep the collection and original command
together while the result is uncertain.

## How it connects

The Memory panel supplies the collection and readable sources, and the form confirms the
save once the receipt has been checked.

The [panel](../README.md) supplies the collection and any readable sources.
[Input checks](../memory-panel-store-input.ts) apply the text limit and
restrict preferences to personal Memory. [Requests](../requests/README.md)
checks the receipt before the form confirms the result.

### Business logic

```mermaid
flowchart TD
  decision{"Is the reply missing?"} -->|Yes| yesPath["Check the original save"]
  decision -->|No| noPath["Show the checked result"]
```

- Preferences can be saved only to personal Memory.
- The text must stay within its size limit.
- An explicit busy reply allows a retry with the same reference.
- A missing reply is checked by reference without sending the text again.

## How to run or test it

[Draft examples](memory-input.spec.ts) cover byte limits, invalid characters
and who may save a preference. Run them alongside the
[panel tests](../README.md#how-to-run-or-test-it) for scope changes, retries
and recovery of a lost reply.
