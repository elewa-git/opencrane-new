# Computer lifecycle tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Computer lifecycle tests

**Checking assistant computers**

A computer goes idle or wakes → **Tests run the worker's response** → Requested changes are inspected

An assistant's computer may pause, wake up, fail or need a new image. These tests check how
the background worker responds. A failure could mean a computer pauses too soon, does not
recover or has its access pass sent to the wrong running copy.

## What it is responsible for

Exercise the worker with stored events and a simulated Kubernetes client.
The tests start a disposable event log and use temporary signing keys.

## Main files

- [Fixtures](computer-fixture.ts) prepare a Computer and its saved history.
- [Idle checks](idle.test.ts) verify when a Computer may pause.
- [Wake checks](wake.test.ts) cover replacement Pods, retries and restarts.
- [Upgrades](upgrade.test.ts) check when Ops may replace the image.
- [Recovery tests](recovery/README.md) check repeated losses and interrupted event reads.

## How it connects

The tests use a disposable event log, temporary signing keys and a simulated Kubernetes
client, so they show which requests were made without proving how a live cluster behaves.

The [Computer lifecycle worker](../../../../libs/computers/lifecycle/README.md)
reads the log and asks Kubernetes for a change. The [test client](kubernetes/README.md)
records requests so these checks can run without a cluster.

<details>
<summary>Technical details</summary>

Check how the Ops worker handles a Computer that goes idle, wakes up or
needs a new image. The worker must avoid giving the wrong Pod a pass.

</details>

## How to run or test it

From the repository root, with Docker available, run the following command.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers
```
