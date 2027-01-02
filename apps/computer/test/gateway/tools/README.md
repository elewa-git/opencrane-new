# Tool calls

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Gateway access](../README.md) › Tool calls

**Checking approved tool calls**

Approve a tool call → **Make the gateway fail** → Check the caller's outcome

A member may approve a tool call that then fails before the tool confirms a result. These
tests check that the waiting caller receives one clear outcome. A failure could leave the
caller without an answer, or keep the call for retry after that caller has gone.

## What it is responsible for

A call that a member approved can fail before the tool confirms a result. The
Computer may keep it for one retry only while the original caller is waiting.

## Main files

- [Approved retry](approved-retry.test.ts) fails an approved call at the gateway
  and checks what its caller receives.

## How it connects

The tests use two local HTTP servers to exercise the tool forwarder, which may keep an
approved call for one retry only while its original caller waits.

The checks call [the tool forwarder](../../../src/gateway/tools/README.md)
through two local HTTP servers. The [gateway tests](../README.md) cover access
to models and tools.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/gateway/tools
```
