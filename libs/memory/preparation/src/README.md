# Checking a saved night

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Nightly Memory requests](../README.md) › Checking a saved night

**Preparing nightly Memory work**

Find a due night → **Check its two identifiers** → Let Memory read the night

A scheduled night reaches Memory as two saved identifiers. The code here sends that request,
checks it on arrival and tells the dispatcher when to try again. This happens before Memory
reads anything about the night.

## What it is responsible for

Check the private request before Memory reads a saved night. Keep the
preparation result out of the response.

## Main files

- [Handler](handler.ts) registers the job and sends a due night to Agent Gateway.
- [Request](request.ts) names the route and checks both identifiers.
- [Receiver](receiver.ts) tells the dispatcher when it should retry.
- [Types](preparation.types.ts) describe the installed preparation operation.

## How it connects

Agent Gateway owns the private connection and passes valid references to Memory, which
checks permission and the allowance.

[Agent Gateway](../../../../apps/agent-gateway/README.md) owns the socket.
[Memory](../../changes/README.md) owns permission and allowance checks.

### Business logic

```mermaid
flowchart TD
  decision{"Are both identifiers valid?"} -->|Yes| yesPath["Pass them to Memory"]
  decision -->|No| noPath["Reject the request"]
```

- Both identifiers must be valid before the request goes further.
- The preparation result stays out of the response, so the dispatcher learns only how to
  proceed.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
