# Memory writes and recovery

## Callers and limits

Import `acquireMemoryWrite` and `MemoryBusy` from `@opencrane/memory-changes`.
Saves, corrections and deletions share this queue in each Server process. Always release the returned
place when the operation ends. The process admits four active writes and
eight waiting writes. Each member can have one active and one waiting write.
The same member cannot reserve the same scope twice. A waiting write has
100 ms. On release, the first eligible waiter takes the free place.

[Server](../../../apps/server/README.robot.md) owns the HTTP status and supplies
the database and event store. Corrections and deletions take a command lock
before a fact lock. Both use a conditional append to the scope stream. Other processes have their own queues. The
in-process limit alone cannot prevent a concurrent append on another server.

## Watching loaded revisions

Import `memoryChanges` from `@opencrane/memory-changes/watch-revisions`.
The Server bridge keeps one reader per turn. Start at the earliest saved
load position for that person. Check up to 128 later events within ten
seconds. If another page adds evidence, start from the earliest load again.

Pass a correction or deletion id to [Recall](../recall/README.robot.md#withdrawing-loaded-facts).
Advance past that event only after an unchanged result. Ask Recall about
expiry even when the poll found no events. The cursor belongs to this
connection. Saved events let the reader start again after a restart.

## Assistant changes

Import `rememberToolResult` from `@opencrane/memory-changes/remember-tool`
and `checkAgentChange` from `@opencrane/memory-changes/agent-lineage`.
Import `RememberAdmission`, `RememberLineageAccess` and `AgentChangeAdmission`
from [`@opencrane/memory-changes/agent-admission/types`](src/agent/admission.types.ts).
Server verifies the call and supplies the current rights, deadline and
turn. [Recall](../recall/README.robot.md) checks the signed revisions.
Use the private key check supplied by Server. Reject message sources
on a new fact from an assistant.

For Correct and Forget, pass the saved turn, the original permission check,
its deadline and the prepared scope rows together as `AgentChangeAdmission`.
Combine the prepared scope history with later
changes. Confirm the conversation, turn and grants before using the
result. Check every supporting revision including the target. Keep the
target out of its own replacement's dependencies. A later loss of access
can withhold a receipt even when the command was saved.

## Tool receipts

Import `RememberReply` and `ChangeReceipt` from `@opencrane/memory-changes/tool-receipts`.
Use the return types of the write functions, including their unconfirmed
outcomes. Server combines these with the signed Recall page when choosing
the [private tool reply](../main/README.robot.md#private-tool-replies).

## Reading a request

Use [the command reader](src/command-input.ts) for paths and bodies. Server
passes a function that applies the requested Protocol validator. A private
tool supplies a value which the reader checks against the same contract.
Return the validator's output even when it has a different type from its input.

A malformed path raises `MemoryRefused`. Check permission before asking for
the body. A rejected body raises the original Zod validation error so Server
can distinguish these responses without exposing private fields.

## Saving a fact

Use `/commands` for `remember`, `readCommand` and `reconcileCommands`. A new
save checks access and source references, takes the command lock and checks
the scope history again. An identical retry can recover the first receipt.
Reuse the command id with different input and a current fact raises a conflict.
A retry never needs to decrypt a superseded or erased fact.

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
The event history decides which revision is current. [Models](../../models/main/README.md)
checks whether the corrected value is still available.

A saved `memory.forgotten` hides the fact. Report erasure as complete only after
a matching `memory.cleanup_recorded` confirms it. An interrupted request can
look up its receipt without appending another change.

## Cleanup after a change

Use `@opencrane/memory-changes/cleanup` in [Ops](../../../apps/ops/README.robot.md#verified-memory-key-cleanup).
Register `memoryCleanupHandler` with the key directory and a separate content
connection. Match the saved change before deleting keys. Verify the read
position and search fields before appending `memory.cleanup_recorded`
at the checked scope position. An unavailable result records exhausted
retries. It does not prove removal.

Run `recoverMemoryCleanup` before starting workers. Scan in groups of 256.
Recreate missing jobs and retry retained failures under their own job ids.
If the completion was saved before the queue failed, finish that job without
deleting keys again. [Restart tests](../../../apps/ops/test/memory/worker-memory-cleanup.test.ts)
use separate jobs and content databases. Offline replay never runs cleanup.

## Sources and permission checks

Use `/sources` to check a member statement against both requester and command.
Only a person scope can cite a message. [History](../history/README.robot.md)
checks current conversation rights and the saved message. Missing access
refuses the write.

Import `AgentChange` and `WriteAuthority` from
[`/change-authority/types`](src/change-authority.types.ts).
Use `/change-authority` to confirm a correction or deletion. A human change
runs the supplied fresh check. An agent change checks saved membership before
confirming access. A confirmed denial takes priority. On another error, check
membership again so a removal saved during the attempt still takes precedence.
Keep the caller's deadline throughout.

## Retrying an interrupted command

Import `PrincipalKind` and `CommandLookup` from
[`/command-history/types`](src/command-history.types.ts).
Use `/command-history` to derive the reference from the silo, principal kind,
requester, scope and command id. A principal is the person or agent that issued
the command. Pass the scope, requester, command id and principal kind together
as a `CommandLookup`. The default kind is human. Keep the deadline and the
rows read so far separate because both may change during a retry.
Reading continues after the last supplied sequence and refuses
a row from another silo. The matching event must have the same command id,
principal kind and requester.

Use `/journal` with the private directory and that reference. Each entry holds
the revision identity, requester, command id, input digest and recovery stage.
It contains no fact text. `JournalStage.Prepared` stores `prepared` before
the attempt. Save `JournalStage.AwaitingConfirmation` as `unknown` just before
the append. A restart must check the original outcome before retrying.
`JournalStage.Failed` stores `failed` after a confirmed failure.
For older records without an append deadline, use the
file modification time plus two seconds. The journal writes a private pending
file, syncs it, renames it and syncs the directory. Recovery checks saved events
before clearing the files.

## Maintenance settings and history

Import the settings handlers from `@opencrane/memory-changes/maintenance`.
Server checks the session and read access for
`GET /api/memory/:scopeId/maintenance` and
`GET /api/memory/:scopeId/maintenance/:runId`.

For `POST /api/memory/:scopeId/maintenance/binding`, the writer reads the
scope history before starting the short access check. It checks membership
and scope rights on every change. It checks the assistant and payer only
when enabling maintenance. A successful change appends one
`memory.maintenance_bound` event. A retry with identical settings returns the
original receipt. An occupied command id or stale revision conflicts.
No call to a model starts here.

The history reader checks the scope position and projection generation
before and after reading. Its page reference is bound to the silo, scope
and requester. Show a prepared allowance in cents and leave the actual
charge unavailable until spending evidence exists. The
[preparation tests](../../../apps/server/test/memory/maintenance/memory-maintenance-preparation.test.ts)
cover a changed binding, a missing route and recovery of a saved night.

## Nightly preparation

Import `prepareNightlyMaintenance` from `@opencrane/memory-changes/nightly`.
Read the original night and its scope before checking access. Look for the
saved result first. Recover a missing receipt from the exact budget event
before requesting another allowance. If the outcome cannot be checked,
leave it unconfirmed and keep dispatch disabled.

Require the original settings, unchanged revisions and an unoccupied scope
within 15 minutes of the intended time. A personal run has a 100-cent limit.
[The models process](../../../apps/server/src/models-main.ts) supplies the
budget actor, provider secrets and deployment check. Confirm membership,
grants, computer, tool policy and provider before the actor writes the
allowance. Keep the final two-second deadline in the queue. The actor owns
the budget event. Memory saves the result on the scope stream.

## Verification

Run `nice -n 10 npm test -- libs/memory/changes/test` for the
[command and journal tests](test/README.md). These use temporary files and
an in-process stream reader.

[Write admission tests](../../../apps/server/test/memory/requests/memory-write-admission.test.ts)
exercise concurrency, expiry and release. [Server tests](../../../apps/server/test/memory/README.md)
cover commands, source checks and recovery. [Tool tests](../../../apps/server/test/memory/mcp/README.md)
cover agent changes and replay. Use the [Server setup](../../../apps/server/README.md#how-to-run-or-test-it)
for PostgreSQL, NATS and OpenFGA.
