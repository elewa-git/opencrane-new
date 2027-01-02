# Hosted tool instances

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Integrations](../README.md) › Hosted tool instances

**Running a hosted tool**

Worker registers a run → **Check or stop it** → Recover the saved result

A member may need to see whether their hosted tool is running, or ask for it to wake or
stop. Server handles those requests and separately accepts status reports from the worker
running the tool. A member who loses a reply can still look up the result.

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

Tools checks access and records each change, and Server uses the result to tell the caller
what can be confirmed.

[Server](../../../README.md) verifies the session or the worker pass.
[Tools](../../../../../libs/tools/instances/main/README.md) checks access and
records the change. Its [results](../../../../../libs/tools/instances/results/README.md)
tell Server whether the caller can confirm a change. These routes do not call
a tool or handle a member’s key.

### Business logic

- Members control their own tools, while administrators can also stop another member's run.
- Accepting wake requests here does not show that hosted tools are available in live use.

## How to run or test it

Start the [Server test services](../../../README.md). From the repository root,
check access, recovery and expired worker passes.

```sh
nice -n 10 npx vitest run apps/server/test/tools/installation/mcp-instance-{http,worker}.test.ts
```
