# Local cluster setup checks

A developer may already have a cluster when setup runs. These tests check how the setup script
handles its existing API address.

## What it is responsible for

Simulate cluster and container commands so a check can catch an unsafe binding or an attempted
deletion without changing a real cluster.

## Main files

- [`cluster-api-binding.sh`](cluster-api-binding.sh) loads the setup functions and supplies controlled replies from k3d and Docker.

## How it connects

The [setup script](../setup.sh) decides whether an existing cluster can be reused. The [development
stack](../../dev-stack/README.md) uses the cluster once it is ready.

See the [devbox guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
bash infra/devbox/test/cluster-api-binding.sh
```
