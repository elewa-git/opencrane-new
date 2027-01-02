# Local cluster setup checks

[OpenCrane](../../../README.md) › [Infrastructure](../../README.md) › [Developer machine setup](../README.md) › Local cluster setup checks

**Checking an existing cluster**

Find an existing cluster → **Check its network address** → Reuse it or stop

A developer may run setup on a machine that already has a cluster. These tests check that
setup notices when the cluster's control address is unsafe. They use pretend command
replies, so no real cluster is changed.

## What it is responsible for

Simulate cluster and container commands so a check can catch an unsafe binding or an attempted
deletion without changing a real cluster.

## Main files

- [`cluster-api-binding.sh`](cluster-api-binding.sh) loads the setup functions and supplies controlled replies from k3d and Docker.

## How it connects

Developers run this check on the setup script before relying on it to reuse a cluster. A
failure means setup could accept a cluster that other machines can reach, or try to delete
one that a developer already has. The simulated replies cover these decisions and leave the
behaviour of a live cluster unproven.

The [setup script](../setup.sh) decides whether an existing cluster can be reused. The [development
stack](../../dev-stack/README.md) uses the cluster once it is ready.

See the [devbox guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
bash infra/devbox/test/cluster-api-binding.sh
```
