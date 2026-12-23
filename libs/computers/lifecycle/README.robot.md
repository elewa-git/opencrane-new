# Computer lifecycle contracts

For people, read [README.md](README.md) first.

## Lifecycle

Import from `@opencrane/computers-lifecycle` or the public `@opencrane/computers` entry point.
The library reads no environment settings.
Ops registers both handlers returned by `lifecycleHandlers`. The first creates a
personal assistant when requested and still allowed by membership. The second
claims a computer for an assistant or replaces its latest lost computer.

`watchComputers` follows the event log and compares each saved computer state with
Kubernetes. Ops supplies the client, token issuer, credential delivery function
and time limits. See [the worker contract](../../../apps/ops/README.robot.md#idle-polling)
for polling, retries and upgrades. `suspendComputer` requires the same ready state
and no open turns. `resumeComputer` accepts an optional expected computer ID
and generation, deadline and cancellation signal. The [chat bridge](../../../apps/server/src/chat/bridge-conversation.ts)
supplies the assistant ID. The [routine wake-up code](../../../apps/server/src/chat/routine-wake.ts)
also supplies the expected computer identity. Check the saved grant again
before returning a pass for the requested computer.

`history` reads one complete stream from its first event. Server uses it for
computer history in chat polling and closure. The existing read counts follow
[the implementation](src/lifecycle.ts) in the
[read inventory](../../../scripts/whole-stream-reads.json).

## Activity

The watcher calls `computerActivity().record` on one tracker as it reads events.
Human posts open turns. Completion and failure close them.
The idle period starts at the later of the computer becoming ready and its last
conversation activity. The extra hour for a new member starts at join or bootstrap,
ends on the first human post or removal and does not extend on survey changes.

## Tests

Run the [worker tests](README.md#how-to-run-or-test-it) with the local NATS
binary. [Recovery tests](../../../apps/ops/test/backfill-lifecycle.test.ts)
cover delayed computer losses and a personal assistant whose owner has left.

```sh
nice -n 10 npx vitest run apps/ops/test/backfill-lifecycle.test.ts
```
