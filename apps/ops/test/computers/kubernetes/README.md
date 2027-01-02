# Kubernetes requests from Ops

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Background worker tests](../../README.md) › [Computer lifecycle tests](../README.md) › Kubernetes requests from Ops

**Checking assistant computers**

Ops prepares a computer change → **A substitute records the command** → The test inspects the request

Ops manages assistant computers by sending commands to Kubernetes, the system that runs
them. These tests capture commands and check the named running copy, the owner of its home
storage and requests to renew credentials. A failure could mean a change is aimed at the
wrong computer.

## What it is responsible for

Keep the arguments and standard input for each test in a temporary directory.
Restore the command search path after each test so other tests use their own client.

## Main files

[The substitute kubectl](../../../../../tests/fixtures/computer/fake-kubectl.ts) records commands and returns the replies
a test supplies. Pass the expected request schema to `input` when checking a
replacement or credential request. The helper validates the recorded JSON before
returning it to the test.

[Pod checks](kubernetes.test.ts) verify the named Pod, the ownership of its home
volume and the request sent when credentials rotate.

## How it connects

Idle and Pod checks share the substitute command, which returns replies chosen by the test.
No live cluster is involved.

[Idle checks](../idle.test.ts) and the Pod checks use
[Isolation](../../../../../libs/isolation/README.md) to prepare the arguments.
[Ops](../../../src/worker/sandbox.ts) starts each command.
These tests run without a live cluster.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/kubernetes/kubernetes.test.ts`.
