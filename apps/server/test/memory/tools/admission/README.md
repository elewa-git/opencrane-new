# Preparing Memory tools for a personal turn

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Memory request fixtures](../../README.md) › [Private Memory tools](../README.md) › Preparing Memory tools for a personal turn

**Offering Memory tools to a personal assistant**

Start a private turn → **Check access around tool discovery** → Offer the tool or refuse it

Reviewing a tool in the past does not give every later turn access to Memory. Server must
check the member, the assistant’s grant and the current turn, then check permission again
before releasing credentials. Failing tests could mean that a tool is offered after access
was lost, or on the strength of an outdated reply.

## What it is responsible for

Check the member, the assistant’s grant and the identity of the current private turn.
During tool discovery, simulate lost access, stale replies and a changed caller.
Refuse the offer if a required check cannot be completed.

## Main files

- [Personal tools](personal-memory-tools.test.ts) checks the original approval
  and repeats the permission check before releasing credentials.
- [Discovery examples](examples.ts) identify the expected requests and replies, and
  name the changes that can happen while waiting for them.

## How it connects

Chat handlers prepare the offer, while a disposable permission service and event store
supply the test membership and grants.

The [chat handlers](../../../../src/chat/README.md) prepare the offer. A disposable
permission service and event store hold the test membership and grants.
[Private turn tests](../native/README.md) check the catalogue of each individual tool.

<details>
<summary>Technical details</summary>

Verify what a Computer can discover before it receives a private tool. A saved review
alone does not grant access to Memory.

</details>

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/tools/admission
```
