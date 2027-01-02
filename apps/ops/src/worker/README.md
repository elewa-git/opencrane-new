# Worker commands

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Workers and operator commands](../README.md) › Worker commands

**Starting a background worker**

Operator names a job → **The choice is checked** → The chosen worker starts

Each background worker does one job, so an operator has to say which one to start. This step
checks that choice before any connection opens. If the name is missing or wrong, the
operator sees the full list of choices.

## What it is responsible for

Check the requested job before the worker opens any connections. Give the
operator the complete list of choices when the argument is missing or invalid.

## Main files

- [Worker modes](modes.ts) names each job and checks the command-line argument.
- [Computer commands](sandbox.ts) read Pod status and send input for computer changes.
- [Tool commands](mcp-kubectl.ts) start short Kubernetes commands for the dispatcher.
  Private command errors stay inside the worker.
- [Connection maintenance](connection-maintenance.ts) opens the private store once.
  Only the scheduled scan can list copies. Both cleanup jobs can check and remove old copies.

## How it connects

The launcher passes in the operator's choice, and the projector uses it to decide which
related tables to keep up to date.

The [launcher](../worker.ts) supplies the argument. The [projector](../projector/README.md)
uses the selected mode to keep related tables up to date.
The [dispatcher](../dispatcher/README.md) handles events separately.
[Isolation](../../../../libs/isolation/workloads/kubernetes/README.md)
checks computer ownership and the personal tool workload before requesting a change.

### Business logic

- Local and packaged workers accept the same arguments.
- When maintaining the private connection store, only the scheduled scan can list stored
  copies.
- Both connection cleanup jobs can check and remove old copies.
- Private errors from tool commands stay inside the worker.

## How to run or test it

Run `nice -n 10 npm run worker -w @opencrane/ops -- invalid-mode` from
the repository root. The worker should list the choices and exit with an error.
Run `nice -n 10 npx vitest run apps/ops/test/tools/mcp-kubernetes.test.ts`
to check the tool commands with a local `kubectl` fixture.
[Worker tests](../../test/workers/README.md) check the operations given to each cleanup job.
