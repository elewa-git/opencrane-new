# Computer lifecycle tests

Check how the Ops worker handles a Computer that goes idle, wakes up or
needs a new image. The worker must avoid giving the wrong Pod a pass.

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

The [Computer lifecycle worker](../../../../libs/computers/lifecycle/README.md)
reads the log and asks Kubernetes for a change. The [test client](kubernetes/README.md)
records requests so these checks can run without a cluster.

## How to run or test it

From the repository root, with Docker available, run the following command.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers
```
