# Background workers

[OpenCrane](../../README.md) › [Applications](../README.md) › Background workers

**Running background work**

Read a saved change → **Run the matching job** → Record the result

## What this is

When someone saves a change, other parts of OpenCrane need to catch up. Ops updates the
information people see, applies permissions and manages assistant computers in the
background. If that information is lost or out of date, operators can rebuild it from the
saved event log.

## Where it fits

```mermaid
flowchart LR
  ops["apps/ops<br/>background workers"] -->|prepares the stream, reads events and saves jobs| data["NATS and PostgreSQL<br/>events, jobs and content"]
  ops -->|checks and updates permissions| fga["OpenFGA<br/>access checks"]
  ops -->|starts, checks and pauses| computer["apps/computer<br/>assistant computers"]
  ops -.->|selects jobs and checks interrupted reads| processing["libs/handlers and libs/projections<br/>reactions and read tables"]
  ops -->|checks each file| scanner["Private ClamAV service"]
  ops -.-> models["libs/models, libs/people and libs/tools<br/>AI, membership, image checks and gateway settings"]
  ops -.-> agents["libs/agents, libs/computers and libs/memory<br/>welcome, computers and Memory checks"]
```

### Business logic

- A new member's computer can stay awake for up to an hour after they join, but their first
  chat message ends that extra time.
- When a member leaves, Ops ends their group memberships and personal access, disables their
  assistant and asks for its computer to pause.
- If that computer is busy or permissions are still changing, the job for the leaving member
  tries again.
- Jobs that remove old credentials cannot read the key or token values.

<details>
<summary>Technical details</summary>

This package belongs to the background workers layer.
[apps/server](../server/README.md) saves changes as [events](../../GLOSSARY.md#event).
The workers read them and run the matching
[reactions](../../GLOSSARY.md#reaction-handler), or background jobs.
Assistant computers run in [Kubernetes](../../GLOSSARY.md#kubernetes).
The workers and server share the [Isolation library](../../libs/isolation/README.md)
to check each computer and give it short-lived access. The [worker](src/worker/README.md)
runs the Kubernetes commands for computers and stops a
[personal tool server](../../GLOSSARY.md#mcp-server-tool-server) after checking the saved run.
[Secrets](../../libs/secrets/README.md) supplies the references for private credentials.
[Observability](../../libs/observability/sanitisation/README.md) checks failure details
and removes private fields before the worker writes a log line.

</details>

## What it is responsible for

- [Prepare the event stream](src/provisioning/README.md) and the dispatcher before workers start.
- Keep read tables current for people, chats, providers, files, tools and personal tool choices.
- Keep add-on requests and spending tables current.
- Apply saved permission and outside-network rules.
- Share the database with the server through small, separately bounded pools.
- Run the [Computers](../../libs/computers/README.md) jobs to create personal assistants
  and claim a computer for each assistant.
- Start and pause computers while keeping their files.
- Record confirmed model costs and stop affected work at a spending limit.
- Use [Tools](../../libs/tools/README.md) to prepare reviewed gateway settings in saved order.
- Run [image checks](../../libs/tools/hosted/registration/src/hosted-image-check.ts)
  for [supported platforms](../../libs/events/tools/registration/src/platform.ts)
  using [local files](../../libs/tools/images/inputs/README.md) and restore missing jobs after a restart.
  [Save a decision](src/dispatcher/images/image-admission-writer.ts) only with the original scan proof.
- Prepare private answer keys. Use [Agents](../../libs/agents/README.md)
  to confirm welcome answers and recover unfinished work.
- Remove forgotten memory keys and old personal connection copies when configured.
- Check saved [Memory revisions](../../libs/memory/recorded-facts/README.md) and record
  nightly preparation without sending a task to a computer.
- Provide replay, failed-job inspection and handler upgrade commands.

Not built yet:

- Enable automatic routine scheduling and execution.
- Start hosted tools through the application.

## Processes it handles

1. **A change is saved.** A worker updates the matching read table.
   The dispatcher runs required background jobs and records their results as events.
2. **A member joins.** The dispatcher applies permissions and model access.
   It creates an assistant and computer only if requested, and checks that the member
   has not since left. Configured private key storage also prepares their answer key.
3. **A member leaves.** The [dispatcher](src/departure-cleanup.ts) asks
   [People](../../libs/people/main/src/membership/departure/README.md) to check the
   removal and save each change. It ends that person's group memberships and
   personal grants, disables their assistant and asks Computers to pause its work.
   If the computer is busy or permissions are still changing, the job retries.
   [Server](../server/src/members/directory/role-routes.ts) reports progress to administrators.
4. **A computer sits idle.** The watcher checks activity before pausing it. A new
   member's computer stays awake while they set up, for up to an hour after joining.
   Their first chat message ends that extra time, wherever they send it.
   A later message wakes the same computer with its saved files. The worker checks
   the computer's own Pod before handing over credentials. When the same Pod is
   still running and ready, the worker can skip a restart simulation. Image changes
   take effect when a paused computer starts again.
5. **Private data needs cleanup.** Saved corrections, forgetting and connection
   changes trigger cleanup jobs. [Tools](../../libs/tools/accounts/README.md) checks
   the saved profile before asking [Secrets](../../libs/secrets/README.md) to remove
   an old credential. Only the scheduled scan can list old copies. Neither
   cleanup job can read key or token values. Failed cleanup can resume after restart.
   [Memory](../../libs/memory/cleanup/README.md) checks that old
   keys and search entries are gone. A fact stays hidden while cleanup runs.
6. **An operator rebuilds data.** Replay restores tables or permissions from events.
   It does not repeat outside actions; some rebuilds require readers and workers to stop.
7. **A release changes background jobs.** With writers and workers stopped, the
   upgrade tool adds jobs for changed subscriptions while retaining completed work.
   Startup and upgrades use the same list of jobs from [Handlers](../../libs/handlers/README.md).
   Startup waits for the required upgrade before starting workers.
8. **A job uses its last retry.** An operator checks the
   [failed jobs report](../../libs/handlers/jobs/README.md). Cancelling an original
   lets later work on that stream proceed. A diagnostic copy stays available.

## How to run or test it

Run these commands from the repository root with the service settings in
[README.robot.md](README.robot.md#live-workers).
The `members` worker writes read tables in PostgreSQL. If the event log briefly stops
responding, workers that update tables resume at the next event. Check each worker's
log for interruptions and recoveries. A missing event or a failed write stops the worker.
The `dispatcher` worker updates permissions and saves events while running background
jobs. It resumes work after a brief interruption in event delivery, acknowledgement
or computer watcher reads and logs each recovery.
It keeps a small group of database connections for fetching and finishing jobs.
Other connections stay with reactions while they wait for outside services.
On the local stack, the status command shows the dispatcher's latest recovery for each
affected operation.
Only the replay command with `--dry-run` is read-only: it inspects saved event history.

```sh
npm run worker -w apps/ops -- members
npm run worker -w apps/ops -- dispatcher
npm run replay -- members --dry-run
```

The [operator notes](README.robot.md) list focused tests, other workers and recovery commands.

## Folders

- [Workers and operator commands](src/README.md)
- [Recovery and scheduling tests](test/README.md)

## Where to read more

- [Application index](../README.md)
- [README.robot.md](README.robot.md): settings, limits, recovery and test details.
- [apps/server](../server/README.md): requests that save changes.
- [libs/handlers](../../libs/handlers/README.md): reactions and waiting jobs.
- [libs/projections](../../libs/projections/README.md): rebuildable read tables.
- [Why NATS holds the event log](../../docs/adr/0001-event-store-nats-jetstream.md).
