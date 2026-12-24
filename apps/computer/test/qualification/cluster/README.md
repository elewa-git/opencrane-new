# Computer test cluster

Keep the Kubernetes test and the inspection of the host on the same local node.

## What it is responsible for

Reject an unrelated context before a probe creates a namespace. The default
is the development cluster. A disposable Computer cluster needs an explicit
name and its own Kubernetes configuration.

## Main files

- [target.ts](target.ts) checks the context and names the k3d server container.
- [target.test.ts](target.test.ts) covers the default, an isolated cluster and unsafe choices.

## How it connects

The [image check](../../run.mjs) verifies gVisor. The [private turn check](../private/private-turns.mjs)
inspects the same node for files left by a private session. Both use the context
reported by `kubectl` and the node name used by Docker.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/qualification/cluster` without Kubernetes.
For a disposable single-node cluster, set `KUBECONFIG` to its private configuration
and `COMPUTER_TEST_CONTEXT` to its context. Use the prefix `k3d-ocn-computer-`
followed by eight lower-case letters or digits. Both names must match.
