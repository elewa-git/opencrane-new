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
command and request. `@opencrane/computers-control/status` shows affected turns only to the
requester.
Server reads the refusal classes from `@opencrane/computers-control/errors`.
The code that records and verifies a refusal stays private to Control.
Server owns the HTTP switch and keeps it disabled.

## Writer sessions

The [ready identity](../leases/src/commands.ts) check is shared with Leases.
It reads the assistant, Computer, generation and Pod from the current ready record.
Only a checked requester can ask for a [writer lease](../leases/README.robot.md) through
`@opencrane/computers-control/writer`.
Control supplies the callback to check the saved permissions again. Leases
checks that callback during each change and while the session is active.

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
