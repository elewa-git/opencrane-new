# Tool installation

Follow what the server reports about a tool installation.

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

[Integration routes](../../../src/integrations/README.md) handle the requests. The tests
supply sessions, grants and local tool responses.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/installation
```
