# Isolation implementation

Protect processes, check destinations, manage assistant computers and stop personal tool servers.

## What it is responsible for

Check computer and volume ownership. Keep network checks together. The caller decides which sites a person or assistant may use.

## Main files

- [The package manifest](../package.json) lists the supported paths to each operation.
- [protection](protection/README.md) checks that Linux cannot dump private process memory.
- [workloads](workloads/README.md) checks ownership before changing computers or stopping tools.
- [network](../../network/README.md) checks site names, addresses and connections.

## How it connects

[Server](../../../../apps/server/README.md), [Ops](../../../../apps/ops/README.md) and [Models](../../../models/README.md)
import the network, workload or protection module that owns the operation.

## How to run or test it

Run the type check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/isolation/main
```
