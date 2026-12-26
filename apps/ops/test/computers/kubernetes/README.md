# Kubernetes requests from Ops

Check the commands sent to Kubernetes when Ops manages a Computer.

## What it is responsible for

Keep the arguments and standard input for each test in a temporary directory.
Restore the command search path after each test so other tests use their own client.

## Main files

[The substitute kubectl](fake-kubectl.ts) records commands and returns the replies
a test supplies. Pass the expected request schema to `input` when checking a
replacement or credential request. The helper validates the recorded JSON before
returning it to the test.

## How it connects

[Idle checks](../idle.test.ts) and [Pod checks](../../kubernetes.test.ts) use
[Isolation](../../../../../libs/isolation/README.md) to send the commands.
These tests run without a live cluster.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/kubernetes.test.ts`.
