# Thread configuration

Choose the instructions and tools for a turn and check its thread before use.

## What it is responsible for

Keep a fingerprint of the instructions and approved tools. A changed fingerprint tells
the loader to drop the old registration before reusing the conversation.

## Main files

[configuration.ts](configuration.ts) builds the approved tool addresses and instructions.
[thread-reply.ts](thread-reply.ts) checks that a private thread has no path or environments.

## How it connects

The [thread loader](../thread-loads.ts) registers one catalogue for a load.
The [gateway](../../../gateway/README.md) receives the requests that use that catalogue.

## How to run or test it

Run the [thread checks](../../../../test/threads/thread-loads.test.ts) from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/threads/thread-loads.test.ts
```
