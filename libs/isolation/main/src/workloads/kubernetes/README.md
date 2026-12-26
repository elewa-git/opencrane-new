# Kubernetes clients

Prepare the commands for a named Kubernetes namespace and check the replies.
The computer client checks that the Pod belongs to the expected computer before
a caller delivers a short-lived credential.

## What it is responsible for

Claim a computer, check when it is ready and change its running mode.
Before replacing a suspended computer's template, check that it owns its home
volume so its files stay with it. Stop a personal tool server only after checking
that its Pod belongs to the expected run.

## Main files

- [kubernetes.ts](kubernetes.ts) contains the computer client and its ownership checks.
- [mcp-kubernetes.ts](mcp-kubernetes.ts) stops a personal tool server and waits
  until its workload and Pod have gone.
- [kubernetes-field.ts](kubernetes-field.ts) reads nested fields in replies
  about computers and hosted tools. It checks Pod owner references before use.
  A computer needs the expected Sandbox ID. A personal tool server needs
  the first matching controller to have the original StatefulSet ID.

## How it connects

[Server](../../../../../../apps/server/src/computers/sandbox.ts) and
[Ops](../../../../../../apps/ops/src/worker/sandbox.ts) run `kubectl` for each
computer request. They use the command arguments, deadlines and cancellation
signal that the client supplies. The [workload callers](../README.md) import [computer operations](kubernetes.ts) from
`@opencrane/isolation/workloads/kubernetes` and [tool operations](mcp-kubernetes.ts) from
`@opencrane/isolation/workloads/mcp-kubernetes`. The workers decide when a computer should run.
For a tool server, the worker supplies the saved run and stop request. It starts
[each command](../../../../../../apps/ops/src/worker/mcp-kubectl.ts). The client
checks the workload identity before making a change.

## How to run or test it

Run the worker tests with a local stand-in for `kubectl` from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/computers/kubernetes/kubernetes.test.ts apps/ops/test/tools/mcp-kubernetes.test.ts
```

See [personal tool server checks](../../../../../../apps/ops/README.robot.md#personal-mcp-stop)
for tests that need a Kubernetes cluster.
