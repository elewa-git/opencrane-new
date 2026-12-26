# Computer and tool workloads

The server and workers need to agree on which computer can run an assistant's
work. The installation tools need to recognise that same computer during an update.

## What it is responsible for

Check which Pod belongs to the computer and which volume holds its files.
Give callers one way to start or pause the computer and deliver short-lived access.
Stop a personal tool server only when its workload matches the saved run.

## Main files

- [package-readiness.ts](package-readiness.ts) checks the directory before personal work starts.
- [loaded-memory-refused.ts](loaded-memory-refused.ts) identifies unavailable personal context.
- [Kubernetes clients](kubernetes/README.md) manage computers, stop tool servers
  and check replies from the cluster.

## How it connects

The [server](../../../../../apps/server/README.md) opens a connection to a computer.
The [workers](../../../../../apps/ops/README.md) decide when to start or pause it.
The [backup tools](../../../../../infra/package/README.md) use the same ownership checks.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
```
