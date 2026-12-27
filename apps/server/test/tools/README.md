# Tool requests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Tool requests

**Making a tool available to members**

Discover a tool → **Check access and saved choices** → Make an authorised call

A tool passes through several hands before an assistant can use it. An administrator makes
it available, a member requests it and the gateway checks the saved choice before a call.
These tests follow that path, and a failure could mean that someone gains the wrong access
or that a permitted call is blocked.

## What it is responsible for

Check what a member may request, what an administrator can make available and when the
gateway may use the saved choice.

## Main files

- [Integration grants](integrations/README.md) cover access changes and recovery.
- [Tool access](access/README.md)
- [Tool approvals](approvals/README.md)
- [Tool catalogue](catalogue/README.md)
- [Tool installation](installation/README.md)

## How it connects

The tests supply sessions, grants and local tool replies to the integration routes, then
check the result at each stage from discovery to the call.

[Integration routes](../../src/integrations/README.md) handle the requests. The tests supply
sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools
```
