# Demo quote service

This example tool server lets a developer make a repeatable quote request
without using a real customer account.

## What it is responsible for

It advertises demo tools, returns synthetic quotes and can require a
credential for a test that needs to distinguish callers.

## Main files

- [main.ts](main.ts) starts the service. A local test child can let the operating
  system choose a port and report it back to the parent once it is listening.
- [server.ts](server.ts) checks the headers and request before dispatch.
- [demo.types.ts](demo.types.ts) defines what the operator supplies and why a call can fail.
- [tools.ts](tools.ts) defines the demo tools and their replies.
- [credential-tools.ts](credential-tools.ts) handles the credential examples.

## How it connects

The [demo package](../README.md) explains how to run the service.
The [Tools domain](../../../../docs/architecture/areas.md#tools-and-accounts)
owns which tools a member may use. The demo compares the supplied revision
with a digest of its own tool definitions. A matching revision lets a permitted
caller change the quote once. A stale one leaves the quote untouched. These
[tests](../test/README.md) run without product services.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w tests/fixtures/demo-mcp
```
