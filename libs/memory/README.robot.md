# Memory boundaries

## Packages

`@opencrane/memory` is the [shared scope and access package](main/README.robot.md).
[Operation logs](operations/README.robot.md) report timings and fixed reasons for refusals.
Its [shared readers](main/README.robot.md#shared-readers) check access history.
It owns the access decision used by [Server](../../apps/server/src/memory/README.robot.md).
The [request verifier](tools/README.robot.md) checks the signature on a Memory
tool call and matches its fields to the request. The verifier cannot grant access.
[Recorded facts](recorded-facts/README.robot.md) checks supporting revisions
and rebuilds the list of facts supplied to a turn. Models and Conversations
can both use it without importing each other.
[`@opencrane/memory-history`](history/README.robot.md) reads a page or detail
after that check. It also checks the messages referenced by a fact.
[Tool writes](tool-writes/README.robot.md) checks an assistant’s save and
withholds the receipt if the turn lost access.
[Agent evidence](agent-evidence/README.robot.md) checks the original turn
and all supporting facts before a change from an assistant.
[Write admission](write-admission/README.robot.md) manages the queue and input checks.
[`@opencrane/memory-changes`](changes/README.robot.md) asks [`@opencrane/memory-change-access`](change-access/README.robot.md) to
verify sources and confirm permission to change a fact. It saves changes
to facts. [Maintenance](maintenance/README.robot.md) saves nightly settings
and checks a night’s eligibility. [Nightly history](maintenance-history/README.robot.md)
shows saved choices within the original read deadline. [Command recovery](command-recovery/README.robot.md)
tracks interrupted writes and finds the original receipt. Server authenticates
the request. [Initial delivery](initial-delivery/README.robot.md) confirms
the first load before Server passes private text to the Computer.
[`@opencrane/memory-recall`](recall/README.robot.md) checks
the references on a page and signs the returned revisions for this turn.
[Turn privacy](turn-privacy/README.robot.md) checks for corrections, expiry,
lost access and unsafe reports after delivery.
The domain folder has no entry point of its own.

[Ops](../../apps/ops/README.robot.md#verified-memory-key-cleanup) imports
the [cleanup entry point](cleanup/README.robot.md#cleanup-after-a-change)
for the correction and deletion jobs. Nightly checks use
`@opencrane/memory-recorded-facts/memory-lineage` to check supporting revisions.
Rebuilding a read table runs no jobs.

## Data ownership

Server owns the HTTP and computer connections. Saved events carry decisions and
references. PostgreSQL holds the rebuilt view. Neither a row nor a saved scope id
is sufficient evidence of permission. The [Web stores](../../apps/web/state/memory/README.md)
discard protected data when the session changes. [History](history/README.robot.md) owns exact
search. No package here enables semantic search or schedules maintenance.

## Checks

Run the [package checks](main/README.robot.md) for scope changes. For changes to
the request or reply shape, check [Protocol](../protocol/memory/README.md)
and the Web tests too. The [current workspace graph](../../docs/architecture/workspaces.md)
lists direct package dependencies.
