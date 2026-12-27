# Temporary desktop control contracts

For the request path and its callers, read the [package guide](README.md).

## Desktop access

`@opencrane/computers-control/access` checks the saved desktop grant.
A group grant also requires current membership and applied permissions.
Check the positions again before the write. A removal cannot be undone by
a stale permission in OpenFGA. The production control switch stays off.

Before enabling control, verify that removal from a group which grants only
desktop access also prevents a pending control request from being saved.
The desktop check confirms the group before the write. The command also
checks access during the append. Coverage for a change between these two
checks is still missing.

## Requests and retries

`@opencrane/computers-control/request` checks the requester, last human message
and computer generation. Requests use the reviewed computer position. Refusals
use a separate stream for the attempt. A retry must match the original actor,
command and request. Status reads show affected turns only to the requester.
Server reads the refusal classes from `@opencrane/computers-control/errors`.
The code that records and verifies a refusal stays private to Control.
Server owns the HTTP switch and keeps it disabled.

## Internal control operations

The production HTTP switch and writer relay remain disabled. Internal tests use
`@opencrane/computers-control/writer-lease`. Its operations `grantWriter`,
`renewWriter`, `returnWriter` and `endWriter` use the computer stream.
The saved source is Server. Member requests use the requester’s human
identity. A system closure uses the writer-closure identity after a disconnect,
expiry or loss of permission.
Callers supply access checks. `WriterSlot` admits one session for a given silo and
assistant in this process. A new process has its own `writerProxyInstanceId`.
[`writerStream`](../../rfb/src/rfb.ts) checks the slot before forwarding input. The original expiry limits
renewals. Closure without proof leaves work paused. See the
[server control contract](../../../../apps/server/README.robot.md#saved-requester-writer-lease-part-of-58).

Renewals use the original expiry and never extend the session beyond 120 seconds.
When a session closes, the writer waits up to two seconds for pending input
and then up to two more for the Computer’s receipt.
A missing closure receipt keeps the Computer paused.

## Pause requests

[Pausing](../pausing/README.robot.md) owns the supervisor receipts and the
thirty-second deadline. Use the saved result before allowing input. A desktop
grant or the first stop receipt alone cannot authorise the writer.

## Tests

Run the [caller tests](../../../../apps/server/test/computers/control/README.md)
against the disposable Server services. Keep the real control switch off.
[Writer lease tests](../../../../apps/server/test/computers/control/writer-lease.test.ts)
exercise the expiry, pending input and closure results. [Request tests](../../../../apps/server/test/computers/control/takeover.test.ts)
exercise the access checks, the saved request and matching retries.
