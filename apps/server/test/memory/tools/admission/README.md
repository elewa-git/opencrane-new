# Preparing Memory tools for a personal turn

Verify what a Computer can discover before it receives a private tool. A saved review
alone does not grant access to Memory.

## What it is responsible for

Check the member, the assistant’s grant and the identity of the current private turn.
During tool discovery, simulate lost access, stale replies and a changed caller.
Refuse the offer if a required check cannot be completed.

## Main files

- [Personal tools](../../../personal-memory-tools.test.ts) checks the original approval
  and repeats the permission check before releasing credentials.
- [Discovery examples](examples.ts) identify the expected requests and replies, and
  name the changes that can happen while waiting for them.

## How it connects

The [chat handlers](../../../../src/chat/README.md) prepare the offer. A disposable
permission service and event store hold the test membership and grants.
[Private turn tests](../native/README.md) check the catalogue of each individual tool.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/personal-memory-tools.test.ts
```
