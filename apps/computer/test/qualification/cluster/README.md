# Computer test cluster

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer image checks](../README.md) › Computer test cluster

**Checking a Computer image before use**

Name the local test cluster → **Confirm the cluster and its node** → Run the image and private turn checks

Image checks create temporary resources and inspect files on the machine beneath the
cluster. Both activities must happen on the same local node, or the results describe two
different places. The target check rejects an unrelated cluster before a test creates
anything. A failure in its tests could mean that a check inspects the wrong machine.

## What it is responsible for

Reject an unrelated context before a probe creates a namespace. The default
is the development cluster. A disposable Computer cluster needs an explicit
name and its own Kubernetes configuration.

## Main files

- [target.ts](target.ts) checks the context and names the k3d server container.
- [target.test.ts](target.test.ts) covers the default, an isolated cluster and unsafe choices.

## How it connects

The image check uses the selected target when it verifies gVisor, and the private turn check
inspects the same node for files left by a private session.

The [image check](../../run.mjs) verifies gVisor. The [private turn check](../private/private-turns.mjs)
inspects the same node for files left by a private session. Both use the context
reported by `kubectl` and the node name used by Docker.

### Business logic

- The development cluster is the default target.
- A disposable cluster must be named explicitly and use its own Kubernetes configuration.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/qualification/cluster` without Kubernetes.
For a disposable single-node cluster, set `KUBECONFIG` to its private configuration
and `COMPUTER_TEST_CONTEXT` to its context. Use the prefix `k3d-ocn-computer-`
followed by eight lower-case letters or digits. Both names must match.
