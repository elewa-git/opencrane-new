# Computer lifecycle

Each assistant has a computer that can pause between tasks.

## What it is responsible for

Create personal assistants when requested. Claim and monitor their computers.
Track open turns and recent activity before pausing. Resume a computer for new work.

## Main files

- [lifecycle.ts](lifecycle.ts) registers the creation and claim jobs, watches computers
  and handles requests to pause or resume them.
- [computer-activity.ts](computer-activity.ts) records activity and checks for idle time.

## How it connects

[Ops](../../../../../apps/ops/README.md) supplies the idle period and starts the watcher.
[Server](../../../../../apps/server/README.md) requests a wake for chats and routines.
[Isolation](../../../../isolation/README.md) checks and manages Kubernetes workloads.

## How to run or test it

Run from the repository root with the NATS test server available.

```sh
nice -n 10 npm test -- apps/ops/test/idle.test.ts apps/ops/test/wake.test.ts
```
