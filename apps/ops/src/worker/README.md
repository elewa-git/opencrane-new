# Worker commands

The operator chooses a single job when starting the Ops worker. Both the local
and packaged worker accept the same command-line arguments.

## What it is responsible for

Check the requested job before the worker opens any connections. Give the
operator the complete list of choices when the argument is missing or invalid.

## Main files

- [Worker modes](modes.ts) names each job and checks the command-line argument.
- [Tool commands](mcp-kubectl.ts) start short Kubernetes commands for the dispatcher.
  Private command errors stay inside the worker.

## How it connects

The [launcher](../worker.ts) supplies the argument. The [projector](../projector/README.md)
uses the selected mode to keep related tables up to date.
The [dispatcher](../dispatcher/README.md) handles events separately.
[Isolation](../../../../libs/isolation/main/src/workloads/kubernetes/README.md)
checks the personal tool workload against the saved run before requesting a stop.

## How to run or test it

Run `nice -n 10 npm run worker -w @opencrane/ops -- invalid-mode` from
the repository root. The worker should list the choices and exit with an error.
Run `nice -n 10 npx vitest run apps/ops/test/tools/mcp-kubernetes.test.ts`
to check the tool commands with a local `kubectl` fixture.
