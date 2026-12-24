# Desktop viewing record contracts

## Open and stop

Import `computerViewDataSchema`, `computerViewStoppedDataSchema`
and `ViewStop` from `@opencrane/events-computers-viewing/views`.
A session requires `sessionId`, `conversationId`, `computerId`, `assistantId`,
`memberId`, a positive integer `generation` and a zoned `expiresAt`.
A stop repeats these fields and adds a reason from `ViewStop`.

## Refused attempts

Use `computerViewRefusedDataSchema` and `ViewRefusal` from the same module.
A refusal identifies the attempt by `attemptId` and can omit the conversation.
It cannot include session details.

## Control leases

Import the lease checks and `takeoverEvents` from
`@opencrane/events-computers-viewing/control`. A refusal records a digest on
the view stream. `TakeoverEvent` names the records. `TakeoverRefusal` and
`TakeoverEndReason` distinguish a refused request from an ended lease.
`TakeoverPreparation` identifies the request or a timeout while pausing.

`BridgeStopFrame` names the signed request, acceptance, quiet reply and refusal on the
Computer socket. Only a validated reply for the same transfer can advance a pause.
Import `QuietProof`, `executorExited`, `executorStop` and `maxBridgeTurns` from
`@opencrane/events-computers-viewing/stop-proof`. The supervisor checks at most 64 turns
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

## Callers

Import the types `ViewStopReason` and `ViewRefusalReason` from
`@opencrane/events-computers-viewing/views.types`. Both sets of reasons
include `unavailable`. The [registry checks](../../main/test/registry.test.ts)
pin their independent wire values and the schemas used for replay.
