# Computer lifecycle

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Computer lifecycle](../README.md) › Source

**Giving an assistant a computer**

Assistant is created on request → **Its computer is claimed and watched** → Computer pauses or wakes for work

Assistants need a computer during a task, and that computer can pause between tasks. This
code claims it, follows its activity and resumes it when new work arrives.

## What it is responsible for

Create personal assistants when requested. Claim and monitor their computers.
Track open turns and recent activity before pausing. Resume a computer for new work.

## Main files

- [models](models/README.md) describes the computer states, passes and settings shared by these files.
- [lifecycle.ts](lifecycle.ts) registers the creation and claim jobs, handles requests to pause
  or resume a computer and brings each Pod into line with its saved state.
- [computer-watch.procedure.ts](computer-watch.procedure.ts) follows new events and decides when to check each
  computer again.
- [computer-identity.logic.ts](computer-identity.logic.ts) tells which claim and which Pod the saved events
  refer to.
- [departure.ts](departure.ts) checks personal computers when a member leaves.
- [child-start.ts](child-start.ts) checks a side conversation against its saved start request.
- [turns.ts](turns.ts) records a turn on the selected computer after checking admission.
- [computer-activity.ts](computer-activity.ts) records activity and checks for idle time.

## How it connects

[Ops](../../../../apps/ops/README.md) supplies the idle period and starts the watcher.
[Server](../../../../apps/server/README.md) requests a wake for chats and routines.
[People](../../../people/README.md) supplies the personal assistant ID
and [checks the removal](../../../people/main/src/membership/departure/README.md)
when confirming a loss.
[Isolation](../../../isolation/README.md) checks and manages Kubernetes workloads.

### Business logic

- A side conversation must match its saved start request.
- When a member leaves, People checks their removal before Lifecycle records a personal
  computer as lost.

## How to run or test it

Run from the repository root with the NATS test server available.

```sh
nice -n 10 npx vitest run apps/ops/test/computers/idle.test.ts apps/ops/test/computers/wake.test.ts
```
