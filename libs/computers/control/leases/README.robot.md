# Desktop writer contracts

Read the [package guide](README.md) for the request path and responsibilities.

## Internal control operations

The production HTTP switch and writer relay remain disabled. Internal tests use
`@opencrane/computers-control-leases`. Its operations `grantWriter`,
`renewWriter`, `returnWriter` and `endWriter` use the computer stream.
The saved source is Server. Member requests use the requester’s human
identity. A system closure uses the writer-closure identity after a disconnect,
expiry or loss of permission.
Callers import command types from `@opencrane/computers-control-leases/types`
and supply access checks. `@opencrane/computers-control-leases/session` owns
`WriterSlot`. It admits one session for a given silo and assistant in this
process. A new process has its own `writerProxyInstanceId`.
[`writerStream`](../../rfb/src/rfb.ts) checks the slot before forwarding input. The original expiry limits
renewals. Closure without proof leaves work paused. See the
[server control contract](../../../../apps/server/README.robot.md#saved-requester-writer-lease-part-of-58).

Renewals use the original expiry and never extend the session beyond 120 seconds.
When a session closes, the writer waits up to two seconds for pending input
and then up to two more for the Computer’s receipt.
A missing closure receipt keeps the Computer paused.

## Computer identity

Control and Leases import `readyIdentity` from the [command checks](src/commands.ts).
`@opencrane/computers-control-leases/commands` loads only validators. Both readers
check the assistant, Computer and Pod identifiers and require a positive integer
generation. Ignore other fields on the ready event before comparing identities.

## Session checks

`WriterSlot` checks the saved lease twice around an access check. The second
read must name the same position. A fresh check then has 1,500 ms to confirm
the member’s access. The slot checks again every 250 ms. The original expiry
and the monotonic clock limit renewals even if the system clock moves.
A consumed session cannot reopen after a disconnect.

## Verification

Run the [writer lease tests](../../../../apps/server/test/computers/control/writer-lease.test.ts)
with the disposable NATS server. The [request tests](../../../../apps/server/test/computers/control/takeover.test.ts)
also exercise the access checks from [Control](../main/README.robot.md).
