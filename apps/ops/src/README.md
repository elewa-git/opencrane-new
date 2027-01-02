# Workers and operator commands

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Background workers](../README.md) › Workers and operator commands

**Keeping an installation running**

A member's request is saved → **Workers finish the follow-up work** → The server reads the updated tables

Some work carries on after a member's request has ended, such as waking an assistant's
computer or cleaning up after someone leaves. These programs carry out that work in the
background. Operators also use them to inspect jobs and repair an installation.

## What it is responsible for

The worker reacts to saved events, manages computer lifecycles and schedules
routine work. Operator commands provide explicit ways to inspect or repair an
installation. A replay can replace stored data. Use the type check below to
verify a code change without starting a replay.

## Main files

- [Provisioning](provisioning/README.md) prepares the stream and the consumer that tracks delivery.
- [Dispatcher](dispatcher/README.md) manages database pools, failed jobs and subscription upgrades.
- [Worker commands](worker/README.md) list the supported arguments and check the selected job.
- [worker.ts](worker.ts) starts workers with the [enabled reactions](../../../libs/handlers/selection/README.md).
- [Memory cleanup](../../../libs/memory/cleanup/README.md) verifies that
  corrections and deletions have removed old keys and search results.
- [departure-cleanup.ts](departure-cleanup.ts) coordinates
  [membership cleanup](../../../libs/people/main/src/membership/departure/README.md)
  and [computer suspension](../../../libs/computers/lifecycle/src/departure.ts).
- [Agents](../../../libs/agents/personal/onboarding/completion/README.md) checks and recovers welcome answers.
- [Table workers and computer watchers share a read failure check](../../../libs/handlers/recovery/README.md).
- [Projector](projector/README.md) resumes a live read without repeating a table update.
- [Computer lifecycle](../../../libs/computers/lifecycle/src/README.md) provides the
  reactions and watcher that the worker runs for assistant computers.
- [hosted-image-inputs.ts](dispatcher/hosted-image-inputs.ts) supplies trusted settings for the
  [Tools image checks](../../../libs/tools/hosted/registration/src/hosted-image-check.ts).
- [The Tools stop handler](../../../libs/tools/instances/main/src/mcp-stop.ts) checks a saved stop request before asking Isolation to stop a tool server.
- [Routine workers](routines/README.md) keep the existing scheduling checks together.
- [Migrations](migrations/README.md) run the existing payer and model grant upgrades.
- [ops.ts](ops.ts) selects a job or upgrade command.
- [replay.ts](replay.ts) rebuilds derived data from saved events.

## How it connects

The server handles requests from members, while these workers react to the events it saves
and keep the tables behind its answers up to date.

The [server](../../server/README.md) handles requests from members.
Both use the [Kubernetes client](../../../libs/isolation/workloads/kubernetes/README.md)
to check the computer's Pod and deliver its short-lived credential.
The [operations package](../README.md) explains which background process to
run, and the [tests](../test/README.md) check recovery and repetition.

### Business logic

- A replay rebuilds derived tables from saved events and can replace stored data, so use the
  type check when you only need to verify a code change.
- A saved stop request is checked before Isolation is asked to stop a tool server.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w apps/ops
```
