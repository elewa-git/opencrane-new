# Hosted tool instances

Server lets members control a running tool and accepts status reports from
its registered worker. It checks these callers separately.

## What it is responsible for

Let members inspect, wake or stop one of their hosted tools. An administrator
can stop a run. Both can recover the result of their own request after losing
a reply. A status read never starts a tool.

## Main files

- [Member and admin routes](instance-routes.ts) check the caller and request.
  A missing reference and another member’s reference give the same reply.
- [Worker reports](instance-worker.ts) check a short-lived pass against the
  current run. A new registration cancels any outstanding work for the old one.
- [Request limits](instance-input.ts) and [worker types](instance.types.ts)
  describe the accepted run ID, body size and lifetime of a registration.

## How it connects

[Server](../../../README.md) verifies the session or the worker pass.
[Tools](../../../../../libs/tools/instances/main/README.md) checks access and
records the change. Its [results](../../../../../libs/tools/instances/results/README.md)
tell Server whether the caller can confirm a change. These routes do not call
a tool or handle a member’s key.

## How to run or test it

Start the [Server test services](../../../README.md). From the repository root,
check access, recovery and expired worker passes.

```sh
nice -n 10 npx vitest run apps/server/test/tools/installation/mcp-instance-{http,worker}.test.ts
```
