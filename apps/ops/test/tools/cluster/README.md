# Tool servers on Kubernetes

Check which hosted tool servers Kubernetes accepts and which services they can reach.

## What it is responsible for

Exercise the installed admission rules, resource limits and network policies.
Use a claimed secondary development slot so the checks stay clear of the owner stack.

## Main files

[Hosted tool checks](mcp-hosted-k3d.test.ts) submit changed copies of the approved
template and test allowed and refused network connections in disposable namespaces.

## How it connects

The [development stack fixture](../../../../../infra/dev-stack/test/mcp-hosted-fixture.ts)
replays Kubernetes replies locally. It checks that cleanup leaves a replacement
namespace or policy alone. Live checks use the [Ops template](../../../mcp-hosted-template.json).

## How to run or test it

Check cleanup from the repository root without a cluster.

```sh
nice -n 10 node --test --test-concurrency=1 infra/dev-stack/mcp-hosted-fixture.test.ts
```

For live checks, use the [hosted tool instructions](../../../README.robot.md#hosted-mcp-admission).
