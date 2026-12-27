# Routine tables

[Routine tables](README.md)

## Public imports

| Import | Use |
| --- | --- |
| `@opencrane/projections-routines` | Register the projection or read candidate pages |
| `@opencrane/projections-routines/rebuild` | Rebuild or verify the tables from the replay command |
| `@opencrane/projections-routines/presence` | Check whether a silo has any routines |

## Routine presence for member and provider reviews

`providerRoutinePresence` captures `head('routine-*')` and checks that the routines
checkpoint covers it. It reads only the latest position in the silo, using
`routines_silo_position` with `ORDER BY position DESC LIMIT 1`. It never loads a definition
or counts routines. Any row gives `unsupported`. An empty result gives `absent` only
when the projection is current. A missing checkpoint or generation rejects the read.

The result includes the category position, generation and `checkCurrent(deadline)`.
This function rechecks checkpoint coverage, generation and category position without
fetching another routine row. Unrelated events can advance the checkpoint.
A rebuild or new routine event invalidates the result. A missing checkpoint or
generation rejects the check. The reader also runs this check before returning.
See [the routine presence tests](test/provider-routine-presence.test.ts).

## Routine records and offline replay

`routines` uses `ProjectionRunner` and the strict event parser with `foldRoutine`.
`routines` stores current facts and their last event id and position.
`routines_owner_position` indexes silo, the saved definition's owner id and position.
It supports bounded own-routine pages without selecting other owners or private JSON.
`routines_silo_position` indexes `(silo, position)` for bounded admin lists and their
one-row latest-position lookup. The owner index still serves mine pages.
Initialisation adds both indexes to existing tables; replay recreates them.
`routine_occurrences` stores each due with its frozen definition, activation, Stop
request and first terminal result. It retains the due event id/position and terminal
reference. Late records must match the original run even after later runs finish.
The send-authorisation and final access records must match the saved activation and
precede a terminal result. They advance the routine's event position but do not mark
delivery as proved.
`routine_occurrences_position` indexes `(silo, routine_id, position)` for bounded
run pages. Terminal updates change data only, preserving the original paging position.
Skipped dates and missed ranges are single rows. A missed range is identified within
its silo/routine by schedule revision and first/last local dates. It is never expanded.
Legacy facts remain `legacy-needs-migration` with `executionAvailable: false`.
Instructions remain bounded plaintext; projection and replay need no instruction keys.

`rebuildRoutineProjection` holds the runner lock and uses the ordinary runner inside
one PostgreSQL transaction. Drop/create, receipts, checkpoint and generation roll back
on interruption. `verify` compares all rows at the live checkpoint before catching up
to the captured event position. Keep readers and workers stopped until commit.
Tests: `PG_TEST_URL=… nice -n 10 npx vitest run libs/projections/routines/test/routines.test.ts`.
They use real NATS/PostgreSQL and guarded worker/replay child processes.
Fresh-install live qualification is NOT RUN.

## Routine candidate pages

`routineCandidatePage` reads at most 50 `(routine_id, position, created_position)`
references for one silo, strictly after the supplied original event position.
The `routines_silo_created_position` index on `(silo, created_position)` serves
this query. Updates never change `created_position`, so edits cannot repeat a row
and new routines follow the cursor regardless of their ids. No status, next-time
or occupied-run filter hides candidates. The helper selects no private JSON.
It requires the routine checkpoint to reach the caller's captured event position
and returns the projection generation so a caller can refuse a pre-rebuild cursor.
SQL selects references only; the ops scanner reads real history and decides in
TypeScript. Its [scan contract](../../../apps/ops/README.robot.md#bounded-routine-candidate-inspection)
defines when later additions are picked up and how callers retain progress.

Initialisation adds `created_position` with zero for existing rows. Zero means the
original event position is unknown; candidate reads refuse that silo until replay.
Stop routine readers and workers, then run `npm run replay -- routines
--confirm-routines-stopped` to recover the positions. Do not use `--verify` for
this upgrade: older rows deliberately differ. Subsequent verification must pass.
Replay rebuilds the index and invalidates earlier continuations without executing
routines. Keep readers stopped until replay commits.
