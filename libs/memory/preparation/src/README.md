# Checking a saved night

The dispatcher identifies a scheduled night by two saved identifiers.

## What it is responsible for

Check the private request before Memory reads a saved night. Keep the
preparation result out of the response.

## Main files

- [Handler](handler.ts) registers the job and sends a due night to Agent Gateway.
- [Request](request.ts) names the route and checks both identifiers.
- [Receiver](receiver.ts) tells the dispatcher when it should retry.
- [Types](preparation.types.ts) describe the installed preparation operation.

## How it connects

[Agent Gateway](../../../../apps/agent-gateway/README.md) owns the socket.
[Memory](../../changes/README.md) owns permission and allowance checks.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.
