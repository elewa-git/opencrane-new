# Tool servers on Kubernetes

Check which hosted tool servers Kubernetes accepts, which services they can reach
and when a personal tool server can stop.

## What it is responsible for

Exercise the installed admission rules, resource limits and network policies.
Use a claimed secondary development slot so the checks stay clear of the owner stack.

## Main files

- [Hosted tool checks](mcp-hosted-k3d.test.ts) submit changed copies of the approved
  template and test allowed and refused network connections in disposable namespaces.
- [Personal tool checks](mcp-personal-k3d.test.ts) verify the identity of a running
  tool before stopping it. An old request must leave a replacement Pod alone.

## How it connects

The [development stack fixture](../../../../../infra/dev-stack/test/mcp-hosted-fixture.ts)
replays Kubernetes replies locally. It checks that cleanup leaves a replacement
namespace or policy alone. Live checks use the [Ops template](../../../mcp-hosted-template.json).

## How to run or test it

Check cleanup from the repository root without a cluster.

```sh
nice -n 10 node --test --test-concurrency=1 infra/dev-stack/mcp-hosted-fixture.test.ts
```

The personal tool suite also checks the namespace setting without a cluster.
Run `nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/tools/cluster/mcp-personal-k3d.test.ts`.

For live checks, follow the [hosted tool](../../../README.robot.md#hosted-mcp-admission)
or [personal tool](../../../README.robot.md#personal-mcp-stop) instructions.
