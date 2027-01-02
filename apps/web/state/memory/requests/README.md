# Memory requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Memory requests and saved facts](../README.md) › Memory requests

**Using saved facts**

Choose a task → **Send or check it** → Show a verified result

Searching for a fact or saving a new one depends on a reply from the server. This part of
the website sends those requests and checks each successful reply before the panel relies on
it. It can also ask what happened to an earlier change.

## What it is responsible for

Check every successful reply before returning it to the caller. Wait briefly
for a permission change when Server explicitly asks for that wait. Stop
waiting when access is refused or the active visit ends.

## Main files

[Reads](memory-panel-reads.ts) checks scopes, facts and sources against the
request. [Read outcomes](memory-panel-reads.types.ts) separate a hidden
fact from a failed read. [Changes](memory-change.ts) sends one command or
asks for its status. [Change outcomes](memory-change.types.ts) distinguish
an accepted receipt from a busy service or a lost reply.

## How it connects

The Memory panel's stores supply the collection and request reference, then use the checked
outcome to update what the member sees.

[Panel stores](../README.md) own the selected scope and command id.
Use [Protocol](../../../../../libs/protocol/memory/README.md) to check replies
from [Server](../../../../server/src/memory/README.md). Sending a status
request never repeats a write.

### Business logic

```mermaid
flowchart TD
  decision{"Did Server ask for a wait?"} -->|Yes| yesPath["Wait briefly for access"]
  decision -->|No| noPath["Return the checked outcome"]
```

- A brief wait for permissions happens only when Server asks for it.
- Waiting stops when access is refused or the visit ends.
- A status check never repeats a change.
- A hidden fact is reported separately from a failed read.

## How to run or test it

Run the [panel tests](../README.md#how-to-run-or-test-it) for permission delays,
malformed replies and changes of scope.
