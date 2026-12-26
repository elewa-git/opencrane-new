# Memory command recovery

Use these functions in the [command handlers](../changes/src/README.md).
They do not authorise access or send a new command.

## Retrying an interrupted command

Import `JournalStage`, `PrincipalKind` and `CommandLookup` from
`@opencrane/memory-command-recovery/command-history.types`.
Use `@opencrane/memory-command-recovery/command-history` to derive the reference from the silo, principal kind,
requester, scope and command id. A principal is the person or agent that issued
the command. Pass the scope, requester, command id and principal kind together
as a `CommandLookup`. The default kind is human. Keep the deadline and the
rows read so far separate because both may change during a retry.
Reading continues after the last supplied sequence and refuses
a row from another silo. The matching event must have the same command id,
principal kind and requester.

Use `@opencrane/memory-command-recovery/journal` with the private directory and that reference. Each entry holds
the revision identity, requester, command id, input digest and recovery stage.
It contains no fact text. [Events](../../events/envelope/README.md) defines
the human and agent values. Read the correction and deletion names from
[Memory receipts](../../protocol/memory/receipts/README.md). `JournalStage.Prepared` stores `prepared` before
the attempt. Save `JournalStage.AwaitingConfirmation` as `unknown` just before
the append. A restart must check the original outcome before retrying.
`JournalStage.Failed` stores `failed` after a confirmed failure.
For older records without an append deadline, use the
file modification time plus two seconds. The journal writes a private pending
file, syncs it, renames it and syncs the directory. Recovery checks saved events
before clearing the files.

## Verification

[Command history](test/command-history.test.ts) checks the deadline, last
sequence, principal and silo. [File recovery](test/journal.test.ts)
checks the stored stages and refuses incomplete records. Run both before
the [Server recovery cases](../../../apps/server/test/memory/changes/remember.test.ts).
