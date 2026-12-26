# Tool calls

Return one clear outcome for each tool call sent through the gateway.

## What it is responsible for

A call that a member approved can fail before the tool confirms a result. The
Computer may keep it for one retry only while the original caller is waiting.

## Main files

- [Approved retry](approved-retry.test.ts) fails an approved call at the gateway
  and checks what its caller receives.

## How it connects

The checks call [the tool forwarder](../../../src/gateway/tools/README.md)
through two local HTTP servers. The [gateway tests](../README.md) cover access
to models and tools.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/gateway/tools
```
