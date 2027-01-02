# Background worker tests

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Background workers](../README.md) › Background worker tests

**Checking background work**

An event or schedule triggers work → **Tests interrupt or repeat it** → Results are compared

Background work can be delivered twice, stopped halfway or handed to another worker. These
tests recreate those situations and check both the saved outcome and what was sent to
outside services. A failure could mean duplicated work, lost progress or access left with
the wrong person.

## What it is responsible for

Verify both the recorded outcome and the work sent to an external service.
Separate tests exercise Kubernetes against a local cluster. The cluster checks
have additional prerequisites in the [operations guide](../README.md).

## Main files

[Computer tests](computers/README.md) cover idle time, wake-up, upgrades and recovery.

- [Tool workers](tools/README.md) check image scans and ownership of personal tool Pods.
- [Routine workers](routines/README.md) check saved occurrences and worker handover.
- [Gateway checks](gateway/README.md) cover Computer credentials and tool catalogue updates.
- [Onboarding](onboarding/README.md) checks how joining starts an assistant and saves welcome answers.
- [People](people/README.md) checks which permissions change when a member leaves.
- [Projector startup](projector/README.md) checks table order, locking and setup failures.
- [Replay](replay/README.md) checks the read boundary, interrupted workers and rebuilt projections.
- [routine-leadership.test.ts](routine-leadership.test.ts) checks who runs the routine scan.
- [Dispatcher tests](workers/dispatch/README.md) check how workers respond to saved changes.
- [Kubernetes tests](computers/kubernetes/README.md) check which Pod can receive a computer credential.
- [Live tool checks](tools/cluster/README.md) cover hosted admission and stopping a personal tool.
- [mcp-kubernetes.test.ts](tools/mcp-kubernetes.test.ts) checks that a personal tool server
  with a running Pod can stop only when the Pod belongs to the expected workload.
- [wake.test.ts](computers/wake.test.ts) checks that a resumed computer waits for its old Pod to go.
- [lifecycle-k3d.test.ts](lifecycle-k3d.test.ts) exercises computer lifecycle changes in Kubernetes.
- [Worker fixtures](workers/README.md) start the real dispatcher and control failures.
- [Memory](memory/README.md) covers startup errors, duplicate scans and cleanup after a restart.
- [Routine fixtures](support/README.md) control clocks and transfers between workers.

## How it connects

Maintainers use these results alongside the server tests, which cover the requests that
start the work. Checks against a local Kubernetes cluster have extra prerequisites.

The tests call the [worker implementation](../src/README.md).
[Server tests](../../server/test/README.md) cover the requests that start
work. Both sets of tests call [Computers](../../../libs/computers/lifecycle/README.md)
and [Isolation](../../../libs/isolation/README.md) directly.
[Routine helpers](support/README.md) let the server tests exercise the worker's
scheduling decisions.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/ops/test/routine-leadership.test.ts
```
