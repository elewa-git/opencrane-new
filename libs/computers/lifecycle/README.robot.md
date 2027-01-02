# Computer lifecycle contracts

For people, read [README.md](README.md) first.

## Lifecycle

Import [computer operations](src/lifecycle.ts) from `@opencrane/computers-lifecycle`.
Import `watchComputers` from [`@opencrane/computers-lifecycle/watch`](src/computer-watch.procedure.ts).
The [`CredentialSink`](src/models/computer-credentials.model.ts) and
[`ComputerWatchOptions`](src/models/computer-watch-options.model.ts) types describe what the
worker supplies. `suspendComputer` takes a `ComputerState` from
[`@opencrane/computers-lifecycle/models/computer-state`](src/models/computer-state.model.ts).
Use `@opencrane/computers-lifecycle/activity` to check when work last kept a computer awake.
The library reads no environment settings.
Ops registers both handlers returned by `lifecycleHandlers`. The first creates a
personal assistant when requested and still allowed by membership. The second
claims a computer for an assistant or replaces its latest lost computer.
Both creation and the activity tracker use
[`personalAssistantId`](../../people/main/README.robot.md#personal-assistant-id)
from People. Replaying the same membership uses the same assistant ID.

`watchComputers` follows the event log and compares each saved computer state with
Kubernetes. Ops supplies the client, token issuer, credential delivery function
and time limits. See [the worker contract](../../../apps/ops/README.robot.md#idle-polling)
for polling, retries and upgrades. `suspendComputer` requires the same ready state
and no open turns. `resumeComputer` accepts an optional expected computer ID
and generation, deadline and cancellation signal. The [chat bridge](../../../apps/server/src/chat/turns/bridge-conversation.ts)
supplies the assistant ID. The [routine wake-up code](../../../apps/server/src/chat/routines/routine-wake.ts)
also supplies the expected computer identity. Check the saved grant again
before returning a pass for the requested computer.

`history` reads one complete stream from its first event. Server uses it for
computer history in chat polling and closure. The existing read counts follow
[the implementation](src/lifecycle.ts) in the
[read inventory](../../../scripts/whole-stream-reads.json).

## Departure

[Ops](../../../apps/ops/src/departure-cleanup.ts) calls
[`suspendPersonalComputers`](src/departure.ts) from `@opencrane/computers-lifecycle/departure`
for the personal assistants found by
[People](../../people/main/README.robot.md#departure-cleanup). Read only their
computer streams using the job deadline and a combined limit of 10,000 events.

Check the member position before pausing a ready computer. `suspendComputer`
reads the stream again independently, without the job deadline. It requires
the same ready event and no open turn. Reuse the saved suspension ID.
Skip missing and retired computers. A busy computer leaves the job open.

For a lost computer, record a second loss once for that removal. This prevents
a delayed claim from using the earlier position after cleanup. A conflicting
claim makes the job retry. The operation makes no Kubernetes request.
Run the [departure tests](../../people/main/src/membership/departure/README.md#how-to-run-or-test-it).

## Computer turns

Use the shared [report refusal](../../conversations/turns/src/report-rejected.ts)
for a turn bound to the wrong Computer. The Server bridge checks the same
constructor before deciding whether to reconnect.

Server calls `turnCommand` from `@opencrane/computers-lifecycle/turns`.
Use [Conversations](../../conversations/main/README.robot.md#turn-admission)
to check eligibility, payer, execution mode and thread. Computer lifecycle
reads the computer summary and copies the requested and saved threads.
It appends one start or close to `computer-<assistantId>` as `turn-lifecycle`.
The event and command share the digest of computer ID, turn ID and event type.

Match the first start before acknowledging a repeated command. A previous
start cannot reopen a closed turn. Only retry a routine start within its
original deadline and after a conditional conflict that rules out publication.
Check access before writing and confirm spending after the write. A saved
refusal remains a refusal even if the original acknowledgement was lost.

Run [computer turns](../../../apps/server/test/computers/computer-turns.test.ts)
and [turn admission costs](../../../apps/server/test/conversations/turns/admission/turn-admission-cost.test.ts)
with the Server test services.

## Starting a side conversation

The [model process](../../../apps/server/src/models-main.ts) supplies
`startRecordedChild` from `@opencrane/computers-lifecycle/child-start`.
The computer supplies the report. Read the parent request and joins from
saved events. Conversations checks the activation and prepares the spending
limit. Ask Models for the current provider and available budget before
calling `turnCommand`. A saved start stays final when a reply goes missing.

Run the [side chat start tests](../../../apps/server/test/conversations/children/delivery/child-start.test.ts)
and [bridge retry tests](../../../apps/server/test/conversations/children/recovery/child-bridge-retry.test.ts).

## Activity

The watcher calls `computerActivity().record` on one tracker as it reads events.
Human posts open turns. Completion and failure close them.
The idle period starts at the later of the computer becoming ready and its last
conversation activity. The extra hour for a new member starts at join or bootstrap,
ends on the first human post or removal and does not extend on survey changes.

## Tests

Run the [worker tests](README.md#how-to-run-or-test-it) with the local NATS
binary. [Recovery tests](../../../apps/ops/test/computers/recovery/backfill-lifecycle.test.ts)
cover delayed computer losses and a personal assistant whose owner has left.

```sh
nice -n 10 npx vitest run apps/ops/test/computers/recovery/backfill-lifecycle.test.ts
```
