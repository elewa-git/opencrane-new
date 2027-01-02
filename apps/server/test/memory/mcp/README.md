# Private Memory tool requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Private Memory tool requests

**Using Memory through an assistant**

Ask the assistant about a fact → **Check the live turn and permissions** → Return or change the fact

Where Memory is set up and enabled, a member can ask their personal assistant to recall,
remember, correct or forget a fact. These tests send such requests through a local gateway
and challenge the caller's identity and permissions. A failure could mean that forged
credentials are accepted, or that a refused request still changes a fact.

## What it is responsible for

Exercise exact Recall, Remember, Correct and Forget through the local Agent
Gateway and the Server’s private Memory handler. Challenge the credentials,
tool policy and scope separately. A refused write must leave the fact unchanged.

## Main files

- [Exact Recall](recall.test.ts) follows a request from the Computer proxy and
  checks the first lookup with a cold projection or permission reader.
- [Service shutdown](lifecycle.test.ts) checks incomplete requests and blocked
  gateway processes during cleanup and replacement.
- [Permission checks](authority/README.md) cover identities and signed requests.
- [Remember](remember/README.md) covers the facts used to justify a new write.
- [Correct and Forget](changes/README.md) cover existing facts and lost replies.
- [Wire examples](examples.ts) state the expected tool names and scope choices
  independently of the production parser.

## How it connects

The Computer proxy replaces the caller’s credentials before a request reaches Agent Gateway,
then Memory checks the active turn and permissions.

The [shared fixture](../../support/memory/mcp/README.md) starts real local
services. The [Computer proxy](../../../../computer/test/support/bridge/README.md)
replaces caller credentials before the request reaches Agent Gateway.
[Memory](../../../../../libs/memory/README.md) checks the active turn and permissions.

## How to run or test it

Use the [Server test services](../../README.md). From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/
```
