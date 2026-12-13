# Demo quote service

This example tool server lets a developer make a repeatable quote request
without using a real customer account.

## What it is responsible for

It advertises demo tools, returns synthetic quotes and can require a
credential for a test that needs to distinguish callers.

## Main files

- [main.ts](main.ts) starts the service.
- [server.ts](server.ts) receives MCP requests.
- [tools.ts](tools.ts) defines the demo tools and their replies.
- [credential-tools.ts](credential-tools.ts) handles the credential examples.

## How it connects

The [demo package](../README.md) explains how to run the service.
[Integration routes](../../server/src/integrations/README.md) handle which tools
a member may use. The demo service can be [tested directly](../test/README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w apps/demo-mcp
```
