# Reviewing a tool catalogue

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Tool requests](../../README.md) › [Tool catalogue](../README.md) › Reviewing a tool catalogue

**Reviewing a tool before use**

Read the tool's price and permissions → **Record the reviewer's choice** → Check for changes before a call

A reviewer approves a tool as it was described at that moment. If the tool server later
advertises different capabilities, a call that was previously allowed must stop before it is
sent. A failure here could mean that an assistant uses a tool in a form nobody reviewed.

## What it is responsible for

Read the original price and approval fields before enabling a tool. Confirm that a change
in the server’s advertised capabilities stops a previously permitted call before dispatch.

## Main files

- [Catalogue examples](examples.ts) define the read tool, its protocol version and the
  choices a reviewer can make.
- [Tool declarations](tool-declarations.test.ts) check incomplete, malformed
  and changed metadata.
- [Hosted discovery](hosted-capture.test.ts) checks that an image, Pod and
  review belong to the same run, including after a lost reply or a worker restart.
  A start with a different writer must stop discovery before its first request.
- [Remote dispatch](remote-catalogue-dispatch.test.ts) checks a local tool
  server before and after a capability change or a catalogue refresh.

## How it connects

Agent Gateway loads the reviewed configuration while an isolated tool server counts incoming
requests, and the hosted checks use simulated observations without running the tool's image.

The [tool catalogue](../README.md) supplies saved definitions. The Agent Gateway loads the
reviewed configuration. Tests use an isolated MCP server to count requests and verify
that a blocked call never reaches it. Hosted checks supply observations of a Pod and
its tools through the [capture transport](../../../../../../libs/tools/hosted/capture/README.md).
They use an isolated event log and do not run the image.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/review
```
