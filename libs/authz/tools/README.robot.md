# Tool access checks

## Inputs

Use the `@opencrane/authz-tools` package from Gateway. The caller supplies the
silo, subject and position as one `ApprovedPosition`. Pass the original
deadline separately. Pass the saved position
of the stream that granted access, even if a newer value is already visible.

## Rules

`requireTrackedPositions` checks the saved map in the order the caller supplied.
Stop on the first refusal. Credential release uses the same check before the
audit write and again before handing a credential to the adapter.

`requireTrackedPosition` reads the latest position before comparing it with
the saved one. The only stream allowed to advance is `mcp-<serverId>` for
the selected server. Any other subject must match its saved position.

`requireOnlyAdmissions` checks that server between two known positions.
When the positions match it performs no further read. A lower position
fails. Start at the saved position plus one. Ignore entries beyond the
requested end. Require the last checked entry to match that end exactly.
The log numbers events across streams, so gaps between these records are
valid. Check each included record against the caller’s silo and
`ToolAdmissionEventType.DispatchAdmitted`.

## Failure and recovery

Reject a policy change, a missing final record, a different silo or an
expired read. Pass the original deadline to every read. Never extend access
while waiting for the tool or a credential. The caller must stop before
releasing the key or forwarding the request if either check fails.

## Verification

[Position tests](test/mcp-position.test.ts) use a NATS fixture and control
the head and stream reads. They verify the interval, silo, subject and
deadline, including that unrelated streams require no history read.
[Concurrent dispatch](../../../tests/integration/models/personal-mcp/test/mcp-personal-concurrency.test.ts)
checks the broker against real permission changes and personal accounts.
