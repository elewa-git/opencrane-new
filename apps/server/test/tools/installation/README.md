# Tool installation

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Tool requests](../README.md) › Tool installation

**Installing a hosted tool**

Request an installation → **Record what the worker observes** → Read the installation status

After asking for a tool to be installed, an administrator needs an accurate account of its
progress. These tests compare the installation worker and status replies with recorded
observations, including failed installations. A failure could mean that the reported status
is wrong or that simply checking it disturbs the running tool.

## What it is responsible for

Check the installation worker and its status routes against recorded observations. A status
lookup must leave the instance alone.

## Main files

- [install-worker-history.test.ts](install-worker-history.test.ts)
- [install-worker-failure.test.ts](install-worker-failure.test.ts)
- [hosted-admission.test.ts](hosted-admission.test.ts)
- [mcp-instance-http.test.ts](mcp-instance-http.test.ts)
- [mcp-instance-worker.test.ts](mcp-instance-worker.test.ts)

## How it connects

The tests send requests to the integration routes with prepared sessions, grants and local
replies, then compare each reported status with the recorded history.

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/installation
```
