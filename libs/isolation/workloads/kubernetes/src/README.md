# Kubernetes client source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Isolation](../../../README.md) › [Computer and tool workloads](../../README.md) › [Kubernetes clients for computers and tool servers](../README.md) › Kubernetes client source

Decide what should run → **Check and prepare the change** → Run the command in the cluster

This folder contains the clients that check assistant computers and personal tool servers before a caller changes them.

## Main files

- [kubernetes.ts](kubernetes.ts) contains the computer client. It is the package root.
- [computer-ownership.logic.ts](computer-ownership.logic.ts) checks that a Sandbox, its Pod and its home volume belong to the expected computer. It is the `/ownership` entry.
- [computer-readiness.logic.ts](computer-readiness.logic.ts) tells whether a computer is ready or has fully stopped. It is the `/readiness` entry.
- [computer-template.logic.ts](computer-template.logic.ts) builds a new claim and the updated Pod template for a paused computer. It is private to this package.
- [mcp-kubernetes.ts](mcp-kubernetes.ts) stops a personal tool server and waits until its workload and Pod have gone. It is the `/mcp` entry.
- [kubernetes.types.ts](kubernetes.types.ts) holds the public type-only definitions (`OperatingMode`, `QueryResult`, `InputProcess`, `RunKubectl`, `SandboxState`, `KubernetesValue` and `KubernetesResource`) for computer state, `kubectl` command runners and retained Kubernetes JSON values. It is the `@opencrane/isolation-workloads-kubernetes/types` entry, where type-only public imports now live.
- [kubernetes-field.ts](kubernetes-field.ts) parses checked JSON from cluster replies, rejects non-object single-resource replies, keeps list entries in order even when malformed, retains all original fields when writing a resource back and reads nested fields, owner references and readiness conditions. It is private to this package.
- [kubernetes-values.ts](kubernetes-values.ts) holds shared polling (`pollIntervalMs`), resource kind names (`ResourceKind`), Sandbox modes (`SandboxMode`) namespace pattern (`namespacePattern`) and computer label constants. It is private to this package.

## Boundaries

The clients supply command arguments, deadlines and cancellation signals. The callers run `kubectl`. Ops chooses the namespace and supplies the saved run when a tool server must stop.

## Who calls it

- [Server computer requests](../../../../../apps/server/src/computers/sandbox.ts)
- [Ops computer requests](../../../../../apps/ops/src/worker/sandbox.ts)
- [Ops tool server commands](../../../../../apps/ops/src/worker/mcp-kubectl.ts)

## How to test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-kubernetes
```

See the [package guide](../README.md) for the worker tests and the [technical guide](../README.robot.md) for exact contracts.
