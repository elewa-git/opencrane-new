# Computer and tool workloads

[OpenCrane](../../../README.md) › [Shared libraries](../../README.md) › [Isolation](../README.md) › Computer and tool workloads

Decide what should run → **Check the workload** → Start, pause, stop or begin work

An assistant's work runs on a computer with its own files, tools and private keys. Before anyone uses or changes that computer, the caller needs proof that it is the right one. This folder holds two packages that provide those checks.

## Which package to choose

| You need to | Use |
| --- | --- |
| Claim a computer, check that it is ready or change its running mode | [kubernetes](kubernetes/README.md) |
| Check that a Pod or home volume belongs to a computer | [kubernetes](kubernetes/README.md) |
| Stop a personal tool server for a saved run | [kubernetes](kubernetes/README.md) |
| Recheck Memory key ownership before a personal turn | [readiness](readiness/README.md) |
| Recognise the shared refusal for unavailable personal context | [readiness](readiness/README.md) |

```mermaid
flowchart TD
  A{What needs checking?} -->|A resource in the cluster| B[kubernetes]
  A -->|Memory keys or personal context| C[readiness]
```

## Who uses these checks

- The [server](../../../apps/server/README.md) opens a connection to a computer.
- The [workers](../../../apps/ops/README.md) decide when to start or pause it.
- The [backup tools](../../../infra/package/README.md) use the same ownership checks.

## How to test it

Run the type checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-kubernetes
nice -n 10 npm run typecheck -w @opencrane/isolation-workloads-readiness
```
