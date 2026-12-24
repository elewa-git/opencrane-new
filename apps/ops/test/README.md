# Background worker tests

These tests check what happens when an event is delivered again, a worker
stops, or another worker takes over a scheduled job.

## What it is responsible for

Verify both the recorded outcome and the work sent to an external service.
Separate tests exercise Kubernetes against a local cluster. The cluster checks
have additional prerequisites in the [operations guide](../README.md).

## Main files

- [projection-reader.test.ts](projection-reader.test.ts) checks which interruptions can be retried.
- [projection-worker-interruption.test.ts](projection-worker-interruption.test.ts) checks that
  member history matches a clean rebuild after a read stops partway through.
- [replay.test.ts](replay.test.ts) checks how records are rebuilt.
- [routine-leadership.test.ts](routine-leadership.test.ts) checks who runs the routine scan.
- [worker-reactions.test.ts](worker-reactions.test.ts) checks how workers respond to saved changes.
- [kubernetes.test.ts](kubernetes.test.ts) checks which Pod can receive a computer credential.
- [mcp-kubernetes.test.ts](mcp-kubernetes.test.ts) checks that a personal tool server
  with a running Pod can stop only when the Pod belongs to the expected workload.
- [wake.test.ts](wake.test.ts) checks that a resumed computer waits for its old Pod to go.
- [lifecycle-k3d.test.ts](lifecycle-k3d.test.ts) exercises computer lifecycle changes in Kubernetes.
- [Support](support/README.md) controls clocks, processes and failures.

## How it connects

The tests call the [worker implementation](../src/README.md).
[Server tests](../../server/test/README.md) cover the requests that start
work. Both sets of tests call [Computers](../../../libs/computers/main/README.md)
and [Isolation](../../../libs/isolation/main/README.md) directly.
[Routine helpers](support/README.md) let the server tests exercise the worker's
scheduling decisions.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/ops/test/routine-leadership.test.ts
```
