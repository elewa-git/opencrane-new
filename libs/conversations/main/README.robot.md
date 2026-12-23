# Conversation contracts

For people, read [README.md](README.md) first.

## Sessions and history

Use `@opencrane/conversations` for session context, public IDs, list cursors,
child activation, spending refusals and write order. Keep IDs beginning with
`routine-session-` out of public chat requests.

Both context readers keep the newest whole exchanges that fit in 24 KiB of JSON.
Private context reads earlier requests by the same person. A recorded Memory event
excludes all assistant prose for its turn, including replies saved before recall.
Shared context stops at the first saved start for the current message. Lost or
unfinished turns carry the outcome `not_completed`.

`@opencrane/conversations/chat-summary` exposes the summary readers. They retain
event positions for retries and account for Memory evidence within a 32 MiB
allowance. The list query accepts 1 to 50 items and defaults to 20. A signed
cursor bound to a different list raises `ConversationListChanged`.

## Participation

Use `@opencrane/conversations/participation` for membership, participation and close
checks. Verify older records against the event store before applying newer changes
from `participation-<id>`. A removal ends the current join. A later join starts a new
period of visible history. Startup checks that the conversation worker has caught
up with older closes.

For inherited access, `requireInheritedChildAccess` checks the creator’s active
membership and the original parent joins for both creator and reader. A new join
cannot restore inherited access. Explicit child joins are checked separately.

## Message commands

Use `@opencrane/conversations/commands` for creation, messages, Stop and saved
history. `chatCommand` checks saved command facts and attachments before invoking
the server’s final access check. It checks the original sender and payload on
a retry and verifies the saved event after an append. Only the requester may
stop a turn. Messages allow up to 32,000 characters and 100 attachments.

`chatHistory` reads conversation records and separate close events in saved
order. Load that history before the final write access check. The server still
checks access before returning any history to a caller.

## Turn delivery

[`requireTurnMember`](src/turns/turn-authority.ts) notes the requester's member stream
position before reading membership. The read and the position check share a two-second
deadline. Inactive membership raises `TurnAdmissionRejected`. A successful read returns
the same check for the caller to repeat before proceeding. Only the member stream
is watched here.

Import `ReportRejected` from `@opencrane/conversations`. The [server bridge](../../../apps/server/src/chat/bridge.ts)
uses `instanceof` to distinguish a permanent refusal from a temporary failure to save a report.
The report reader and turn checks must share this constructor.

`childRequestHeld` keeps a new child waiting for activation and a start URL.
Older records without a matching intent retain their legacy behaviour.
`chatWrite` waits for active report writes before Stop. Later reports wait for
pending stops on the same store and conversation.

`recordBudgetRefusal` writes one `decision.recorded` per refused turn. Recovery
checks the saved computer closure, requester and decision before reusing a
refusal. A conflicting context or an expired deadline stops recovery.

## Tests

Run the [package checks](README.md#how-to-run-or-test-it) from the repository root.
Install the test NATS binary with `sh scripts/fetch-nats.sh` for tests that load
saved conversations. The child conversation and budget recovery fixtures also
use Docker for OpenFGA. Set `PG_TEST_URL` to a test PostgreSQL server where the
fixtures can create and remove disposable databases.

- [Saved command test](../../../apps/server/test/chat-summary.test.ts) checks repeated requests and reports.
- [Stop](../../../apps/server/test/write-priority.test.ts) checks independent conversations.
- [Side conversation test](../../../apps/server/test/child-summon.test.ts) covers recovery and activation.
- [Budget refusal test](../../../apps/server/test/budget-refusal-restart.test.ts) covers a lost decision.

See the [chat contracts](../../../apps/server/src/chat/README.robot.md) for delivery.
