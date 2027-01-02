# Routine record definitions

[Routine record definitions](README.md)

## Public imports

| Import | Use |
| --- | --- |
| `@opencrane/events-routines-records` | Event names, schemas and the envelope check |
| `@opencrane/events-routines-records/definitions` | The registry entries. Only the event registry imports them |

## Routine contracts

Import `RoutineEventType` from `@opencrane/events-routines-records` when writing or matching a
routine event. The event ownership check recognises this runtime export and its aliases.

Design [p4-24-routines.md](../../../../docs/specs/phase-4/p4-24-routines.md), PR row 1.
The [catalogue](../../../../docs/architecture/events.md#routines-and-delegation) describes the fields.
Envelope checks bind stream, server source, actor and command id; they do not prove live rights.
The [routine state](../state/README.robot.md) package replays these records and the
[routine dates](../schedule/README.robot.md) package uses the schedule fields.
This package registers no subscriptions or processes and provides no routes or money ledger.
Tests: `nice -n 10 npx vitest run tests/events/routines/test/routines.test.ts`.

## Checked routine activation receipts

`routineActivationSchema` is exported for the internal admission command. The existing
strict event fields are unchanged. `admission` references the exact budget allocation;
its preparation digest binds the frozen run and prepared input. `rootId` remains the due
record's routine reference, while the allocation contains the actual budget root id.
A saved `senderAttemptId` can recover only the same receipt. No reaction or replay sends
work. See the [catalogue](../../../../docs/architecture/events.md#routines-and-delegation).
`routine.run_send_authorised` uses the same strict run and admission fields, plus the
digest of the checked OAuth configuration and the authorised Kubernetes credential
resource version. Its fold
requires the active run, matching activation, active status and no saved Stop. The
record permits one live sender attempt but never proves that bytes reached the computer.
No handler subscribes to it, and replay never sends the turn.
`routine.run_send_release_authorised` carries the same strict data. Its fold requires the same
active admission and no saved Stop. The live sender saves it only after the custody
read and uses the returned result before sending. Replay cannot use either record.

## Routine removal cause

Modern routine controls accept optional strict `cause: { eventId, position }`.
Envelope validation permits it only on routine.paused with source `access` and
actorId/system principal `opencrane-server`; that combination requires the reference.
The system command and Stop reader verify member.removed, the occupied occurrence and
its frozen membership admission. Schema acceptance alone proves no saved removal.
The pure fold retains the occupied run, pauses scheduling and enables no execution.

## Routine approval Stop cause

`routine.run_stop_requested` also accepts source `approval` with actorId/system principal
`opencrane-server` and required `cause: { eventId, position }`. The command and Stop reader
verify `approval_denied` or `approval_expired` against exact saved approval evidence.
The fold keeps the schedule and occupied run, sets stopRequested, and performs no effects.

## Unconfirmed routine delivery

`routine.run_finished` may include `resultReference`, `heldCents` and `settledCents`
for a confirmed company call. The two amounts are non-negative integer euro cents.
The result reference identifies a private agent tool record; it contains no result
bytes. The server verifies the exact call and settlement before appending the finish.
The existing interrupted form remains valid without these fields. Replay only folds
the saved record and starts no call or budget charge.

`routine.run_stop_requested` accepts source `delivery` only with the server system
actor and a strict `cause: { eventId, position }`. The writer uses reason
`start_unconfirmed` for uncertain delivery or `credential_changed` when custody no
longer matches the send authorisation. It names the exact activation admission as
cause. The Stop reader
checks that earlier admission against the occupied occurrence and sender attempt.
This adds no event type or effect subscription. The existing fold keeps the run
occupied and sets stopRequested; it does not invent a finished outcome.
