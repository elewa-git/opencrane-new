# Requests to change a fact

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Memory messages](../../README.md) › [Correcting and forgetting a fact](../README.md) › Requests to change a fact

**Keeping saved facts accurate**

Review the current fact → **Check the change fields** → Record the change

Someone correcting a fact needs their change to apply to the version they reviewed. These
checks make sure the request names the fact, the revision that was seen and what should
happen to it. A correction carries new text, while a request to forget carries none.

## What it is responsible for

Require the expected revision and a command ID. Keep a member's correction
separate from the list of earlier facts supplied by an assistant.

## Main files

- [target.ts](target.ts) checks the fact and scope IDs.
- [correct.ts](correct.ts) checks the replacement text and its settings.
- [forget.ts](forget.ts) accepts the command ID and revision alone.
- [changes.types.ts](changes.types.ts) derives the request types.

## How it connects

The Memory service uses these checks before it writes an event, and Web applies the same
text rules to the draft.

[Memory changes](../../../../memory/changes/README.md) uses these checks
before it writes an event. [Web](../../../../../apps/web/state/memory/README.md)
checks the draft against the same [text rules](../../save/src/save.ts).

### Business logic

```mermaid
flowchart TD
  decision{"Is this a correction?"} -->|Yes| yesPath["Check the replacement text"]
  decision -->|No| noPath["Accept only command ID and revision"]
```

- Every request needs the expected revision and a command ID.
- A member's correction stays separate from the list of earlier facts that an assistant
  supplies.

## How to run or test it

Run the [request tests](../test/README.md) at the repository root.
