# Thread configuration

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Assistant computers](../../../../README.md) › [Inside an assistant computer](../../../README.md) › [Assistant turns](../../README.md) › [Codex threads](../README.md) › Thread configuration

**Preparing a conversation thread**

Read the turn's permissions → **Compare instructions and tools** → Register tools for the load

An assistant's permissions can change between messages, so an earlier set of tools may no
longer be suitable. The Computer chooses the instructions and tools for each turn and keeps
a fingerprint of them. It uses that fingerprint to spot changes before the conversation is
reused.

## What it is responsible for

Keep a fingerprint of the instructions and approved tools. A changed fingerprint tells
the loader to drop the old registration before reusing the conversation.

## Main files

[configuration.ts](configuration.ts) builds the approved tool addresses and instructions.
[thread-reply.ts](thread-reply.ts) checks that a private thread has no path or environments.

## How it connects

The thread loader registers one catalogue of tools for each load, and the gateway receives
the requests that use it.

The [thread loader](../thread-loads.ts) registers one catalogue for a load.
The [gateway](../../../gateway/README.md) receives the requests that use that catalogue.

### Business logic

```mermaid
flowchart TD
  decision{"Fingerprint changed?"} -->|Yes| yesPath["Drop the old registration"]
  decision -->|No| noPath["Keep the registration"]
```

- A changed fingerprint makes the loader drop the old registration before the conversation
  is reused.
- A private thread must have no path or environments attached.

## How to run or test it

Run the [thread checks](../../../../test/threads/thread-loads.test.ts) from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/threads/thread-loads.test.ts
```
