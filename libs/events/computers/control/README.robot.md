# Desktop control records

## Control leases

Import the lease checks and `takeoverEvents` from
`@opencrane/events-computers-control/control`. The [refusal test](../../../../tests/events/computers/test/takeover-refused.test.ts)
checks that a refusal records a digest on the view stream. `TakeoverEvent` names the records. `TakeoverRefusal` and
`TakeoverEndReason` distinguish a refused request from an ended lease.
`TakeoverPreparation` identifies the request or a timeout while pausing.

`BridgeStopFrame` names the signed request, acceptance, quiet reply and refusal on the
Computer socket. Only a validated reply for the same transfer can advance a pause.
Import `QuietProof`, `executorExited`, `executorStop` and `maxBridgeTurns` from
`@opencrane/events-computers-control/stop-proof`. The supervisor checks at most 64 turns
in one stop request. Confirmation that the executor exited still requires a separate
check of the desktop before control can begin.

A request on the Computer stream identifies the requester,
the Computer generation and the turns to pause. A start requires the receipt
that confirms the pause, the writer session and the two expiry times.
A renewal keeps the original expiry. A confirmed end needs the closure
receipt. A record of uncertain closure has only the requested end reason
in addition to the fields that identify the session.

The [registry](../../main/src/bridge-events.ts) accepts earlier start and
end records from `@opencrane/events-computers/takeover` for replay.
Those records do not satisfy the current lease checks.
