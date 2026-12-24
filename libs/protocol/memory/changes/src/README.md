# Requests to change a fact

Check which fact was reviewed and what its reviewer wants to change.

## What it is responsible for

Require the expected revision and a command ID. Keep a member's correction
separate from the list of earlier facts supplied by an assistant.

## Main files

- [target.ts](target.ts) checks the fact and scope IDs.
- [correct.ts](correct.ts) checks the replacement text and its settings.
- [forget.ts](forget.ts) accepts the command ID and revision alone.
- [changes.types.ts](changes.types.ts) derives the request types.

## How it connects

[Memory changes](../../../../memory/changes/README.md) uses these checks
before it writes an event. [Web](../../../../../apps/web/state/memory/README.md)
checks the draft against the same [text rules](../../save/src/save.ts).

## How to run or test it

Run the [request tests](../test/README.md) at the repository root.
