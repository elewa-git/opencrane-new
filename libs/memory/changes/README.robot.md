# Memory writes and recovery

## Callers and limits

Reserve a place using [write admission](../write-admission/README.robot.md).
Release it on success or failure.

[Server](../../../apps/server/README.robot.md) owns the HTTP status and supplies
the database and event store. Corrections and deletions take a command lock
before a fact lock. Both use a conditional append to the scope stream. Other processes have their own queues. The
in-process limit alone cannot prevent a concurrent append on another server.

[Turn privacy](../turn-privacy/README.robot.md#watching-loaded-revisions)
checks whether later revisions affect facts supplied to a running turn.

## Assistant changes

[Tool writes](../tool-writes/README.robot.md) checks an assistant’s save
against the original request. It uses these commands and their receipt types.
[Agent evidence](../agent-evidence/README.robot.md) checks the turn and all
supporting revisions. Server verifies the signed request.

## Reading a request

Use the [command reader](../write-admission/README.robot.md#reading-a-request)
for paths and bodies. Check permission before reading a body.

## Saving a fact

Use `/commands` for `remember`. Use `/command-status` for `readCommand` and `changeParams`.
Use `/agent-change-receipt` for `readAgentChange` and `/recovery` for `reconcileCommands`. A new
save checks access and source references, takes the command lock and checks
the scope history again. An identical retry can recover the first receipt.
Reuse the command id with different input and a current fact raises a conflict.
A retry never needs to decrypt a superseded or erased fact.

Use `ScopePurpose.Write` to check permission before reading a save command.
Request `ScopePurpose.DescribeRights` to check for permission to correct or
forget a fact. The [command contracts](src/commands.types.ts) keep the original
requester, principal, scope and access deadline with each attempt while the
caller waits for a lock. Keep the order of loaded dependencies on correction.

Before creating a key for a save or a correction, check the full event using
[`memoryStoragePlaceholder`](../../projections/memory/key-custody/src/memory-keys.ts).
Replace the placeholder with the encrypted text before the conditional append.
Use [`MemoryCorrectionReason`](../../events/memory/changes/src/memory-changes.ts)
to distinguish a member’s change from a contradiction found by an assistant.

Server starts a recovery scan after startup. Concurrent scans for the same
directory share the work. Leave an unconfirmed attempt in place until the
saved events and the original deadline rule out a delayed append.

## Save input

[Save fields](../../protocol/memory/save/README.robot.md) describe the command
and the checks Web can perform before sending it. The command handler checks
the whole request including its references before recording a change.

## Corrections and deletions

Use `/correct` and `/forget` for both HTTP requests and private tools. The
[Protocol](../../protocol/memory/changes/README.md) schemas check the fact
path and command. Use the assistant correction schema only for a checked agent
request. A human correction keeps the previous dependencies.
Confirm the caller can use the scope before looking for the fact in PostgreSQL.
The event history decides which revision is current. [Models](../../models/README.md)
checks whether the corrected value is still available.

A saved `memory.forgotten` hides the fact. Report erasure as complete only after
a matching `memory.cleanup_recorded` confirms it. An interrupted request can
look up its receipt without appending another change.

[Cleanup](../cleanup/README.robot.md) checks when Ops can report that old content is gone.

## Sources and permission checks

Use [change access](../change-access/README.robot.md) to check sources on a
new fact and confirm a correction or deletion. Preserve the caller's deadline.
The command still owns the conditional append and any recovery after it.

## Retrying an interrupted command

Use [command recovery](../command-recovery/README.robot.md) to find the saved
receipt and record any interrupted attempt. Check the original deadline,
the event store and the pending attempt before deciding whether to try
again or clear the recovery file.

When a saved command names a nightly settings change, read its receipt with
`bindingReceipt` from [Maintenance](../maintenance/README.robot.md). Use
the original settings even if the member since changed their choice.

## Verification

Run `nice -n 10 npm test -- libs/memory/agent-evidence/test` for the
[evidence tests](../agent-evidence/test/README.md). Verify retries with the
[command recovery tests](../command-recovery/test/README.md).

[Write admission tests](../write-admission/test/memory-write-admission.test.ts)
exercise concurrency, expiry and release. [Server tests](../../../apps/server/test/memory/README.md)
cover commands, source checks and recovery. [Tool tests](../../../apps/server/test/memory/mcp/README.md)
cover agent changes and replay. Use the [Server setup](../../../apps/server/README.md#how-to-run-or-test-it)
for PostgreSQL, NATS and OpenFGA.
