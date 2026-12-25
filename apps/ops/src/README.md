# Workers and operator commands

These programs perform work that continues after a request ends. Operators
can also inspect jobs or rebuild the tables used to answer reads.

## What it is responsible for

The worker reacts to saved events, manages computer lifecycles and schedules
routine work. Operator commands provide explicit ways to inspect or repair an
installation. A replay can replace stored data. Use the type check below to
verify a code change without starting a replay.

## Main files

- [Provisioning](provisioning/README.md) prepares the stream and the consumer that tracks delivery.
- [Dispatcher](dispatcher/README.md) manages database pools, failed jobs and subscription upgrades.
- [Worker commands](worker/README.md) list the supported arguments and check the selected job.
- [worker.ts](worker.ts) starts workers with the [enabled reactions](../../../libs/handlers/main/src/dispatcher/README.md).
- [Memory cleanup](../../../libs/memory/changes/src/cleanup/README.md) verifies that
  corrections and deletions have removed old keys and search results.
- [departure-cleanup.ts](departure-cleanup.ts) coordinates
  [membership cleanup](../../../libs/people/main/src/membership/departure/README.md)
  and [computer suspension](../../../libs/computers/lifecycle/src/departure.ts).
- [Agents](../../../libs/agents/personal/onboarding/src/welcome/README.md) checks and recovers welcome answers.
- [Table workers and computer watchers share a read failure check](../../../libs/handlers/recovery/README.md).
- [Projector](projector/README.md) resumes a live read without repeating a table update.
- [Computer lifecycle](../../../libs/computers/lifecycle/src/README.md) provides the
  reactions and watcher that the worker runs for assistant computers.
- [hosted-image-inputs.ts](dispatcher/hosted-image-inputs.ts) supplies trusted settings for the
  [Tools image checks](../../../libs/tools/catalogue/src/hosted/hosted-image-check.ts).
- [The Tools stop handler](../../../libs/tools/catalogue/src/instances/mcp-stop.ts) checks a saved stop request before asking Isolation to stop a tool server.
- [routine-leadership.ts](routine-leadership.ts) coordinates workers that scan for due routines.
- [Migrations](migrations/README.md) run the existing payer and model grant upgrades.
- [ops.ts](ops.ts) selects a job or upgrade command.
- [replay.ts](replay.ts) rebuilds derived data from saved events.

## How it connects

The [server](../../server/README.md) handles requests from members.
Both use the [Kubernetes client](../../../libs/isolation/main/src/workloads/kubernetes/README.md)
to check the computer's Pod and deliver its short-lived credential.
The [operations package](../README.md) explains which background process to
run, and the [tests](../test/README.md) check recovery and repetition.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w apps/ops
```
