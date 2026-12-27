# Worker subscriptions

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Handlers](../README.md) › Worker subscriptions

**Upgrading background workers**

Load the saved subscriptions → **Compare them with the release** → Report what changed

## What this is

A new release may change which events trigger a background job. An operator then needs to
know which earlier events to replay and which jobs should stop receiving them. This package
compares the saved and proposed subscriptions and lists the differences for each job.

## Where it fits

[Handlers](../README.md) belongs to the [Record domain](../../../docs/architecture/areas.md#record).
The dispatcher and the offline upgrade command both compare the saved list of
subscriptions, called a manifest, with the list for the proposed worker.
The comparison runs inside each caller and has no database or network connection.

```mermaid
flowchart LR
  catalogue["Event catalogue"] -->|Required triggers| checks
  queue["Job queue"] -->|Registered jobs| checks
  dispatcher["Dispatcher startup"] -->|Saved and proposed lists| checks["Worker subscriptions"]
  upgrade["Offline upgrade"] -->|Saved and proposed lists| checks
  checks -->|Events added and removed per job| plan["Dispatcher upgrade plan"]
```

### Business logic

- Each live job must subscribe to exactly the events in the catalogue, in the same order.
- Duplicate jobs and lists with unreadable job or event names are rejected.
- A retired job can still be compared by its old name, without a running copy.
- The comparison only reports differences and does not replay events or change the queue.

<details>
<summary>Technical details</summary>

Compare saved and proposed event subscriptions before starting or upgrading workers.

Check that each live job subscribes to exactly the events in the catalogue.
A subscription tells the dispatcher which saved events should create work for a job.
When a release changes those subscriptions, an operator needs to know which events
to replay and which jobs should stop receiving them.

</details>

## What it is responsible for

- Reject duplicate jobs or triggers in a different order from the event catalogue.
- Sort active jobs by name before the dispatcher saves the list.
- Reject a list whose job names or event names cannot be read.
- Identify subscriptions added to each job and those removed from it.
- Leave the history scan and its checkpoint with the [dispatcher](../main/README.md).

## Processes it handles

**A job gains a subscription.** The upgrade command can count earlier events
that match. The operator can preview the work before changing the installation.

**A job is retired.** Its old name still identifies the subscriptions that
were removed. The comparison needs no running copy of that job.

## How to run or test it

Check the package from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/handlers-subscriptions
nice -n 10 npx vitest run libs/handlers/subscriptions/test
```

Compare two saved manifests without reading the event store.

```ts
import { subscriptionChanges } from '@opencrane/handlers-subscriptions/changes';

const saved = '[{"name":"update-members","eventTypes":["member.joined"]}]';
const removed = subscriptionChanges(saved, '[]');
```

## Where to read more

The [source guide](src/README.md) explains the comparison.
The [tests](test/README.md) include retired jobs and malformed inputs.
The [manifest format](README.robot.md) defines ordering and validation.
The [upgrade cases](../../../tests/integration/handlers/dispatch/test/upgrade.test.ts) exercise the database and event log.
