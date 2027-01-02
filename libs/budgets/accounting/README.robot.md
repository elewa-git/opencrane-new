# Budget accounting contracts

## Callers and permissions

Import `budgets` from `@opencrane/budgets-accounting` and the three bounded reads from
`@opencrane/budgets-accounting/pages`.
Ops runs the projection. Only the budget writer records changes to spending.
Read the [projection tables](../../projections/budgets/README.md)
through the caller's PostgreSQL connection. No reader may write to the event log.

- `/types` supplies `budgetProjectionVersion` and `spendingPageTimeoutMs`.
  Use `AccountingWrite` for the transaction and silo passed to both saves.
  `SpendingCall` keeps the silo until the public page reader selects its fields.
- `/rebuild` exports `initialiseBudgetProjection` for upgrades and
  `rebuildBudgetProjection` for replay and verification.
- `/effects` calculates the latest amount and outcome that Models uses for reconciliation.
- `/progress` exports `readAccountingProgress` for Server’s audit page. Compare the
  selected resolution, permit and projection position in one query. Keep the saved
  decision visible if its current charge cannot be confirmed. The whole page shares
  a two-second deadline. Server checks current access after loading it.

## Spending call accounting

[Accounting](src/accounting.ts) applies live and replayed changes.
[Spending pages](src/spending-pages.infra.ts) reads the saved rows.
[Current effects](src/current-effects.ts) checks which amounts agree.
[Rebuild](src/rebuild.ts) holds the lock during comparison and replacement.

`readSpendingCalls` supplies the server’s
[call spending API](../../../apps/server/README.robot.md#bounded-call-spending).
It returns 20 rows by default, at most 50, plus `next`, the last reservation position when another page
exists. Pass that position as `after` with the same silo and filters. Indexes cover
silo/position, payer, assistant and both filters, with or without `month`.
The optional `month` is strict `YYYY-MM` with months 01–12. It selects the original
UTC reservation month from the saved time, including charges recorded later.
This report never decides whether more spending is allowed.
Each query shares a two-second
read deadline by default; callers may supply their remaining deadline. Returned
`sequence` and `generation` describe the budgets checkpoint read before the rows;
they do not promise an immutable snapshot across pages. Later settlements keep the
original position. No read loads `model_budgets` or reads event history.

`accounting.ts` owns the budgets projection and its `model_budget_calls`
table. It uses the shared budget fold. Rows keep the original identity, time,
attribution and settlement evidence. A null settlement means no charge has
been confirmed. Zero is a confirmed amount except for an explicit unknown
placeholder. Missing usage remains reviewable. Conflicts count once at the
largest recorded amount. No private call text is copied.

Version 7 rebuilds totals, calls and effects using reported usage only.
It replays installed data and replaces all four tables in one transaction,
retaining reader grants, event receipts and the checkpoint. Verification compares all
four tables, reading call and effect rows in batches of 200. An incomplete legacy
call that the shared budget fold cannot read makes the upgrade and reader unavailable;
it does not invent attribution or claim an empty result. Missing upgrades also refuse.
The existing actor remains the only money writer. Replay receives only an event
reader, runs no reactions, and cannot dispatch, settle, release or schedule work.
If replay and cleanup both fail, the aggregate error keeps the replay failure
first and the cleanup failure second. Its cause identifies the cleanup failure.

[Accounting tests](../reconciliation/test/accounting.test.ts) use real NATS/PostgreSQL and actor writes for two payers
and assistants, mixed paging, conflicting/duplicate settlement, UTC rollover,
upgrades, locked-read deadlines and replay equality. Existing root tests still exercise the same projection.
Callers must check current finance access once after loading. There is no authority
fence on this read.

### Saved effect accounting records

The exported `readSpendingEffects` in `spending-pages.infra.ts` reads `model_budget_effects`.
It returns 20 records by default, at most 50, selecting one extra row to find the next
page. `after` is the last returned original event position; optional `permitId` narrows
the silo's records. Both query shapes have ordered indexes. `sequence` and `generation`
describe the checkpoint read before the rows, as with call reads. These are not snapshots
across pages. The shared read deadline defaults to two seconds. Missing tables,
outdated versions and expired reads refuse; there is no history or budget JSON fallback.

Each saved observation, uncertainty or resolution keeps its own event id, position,
time, type, outcome and applicable integer cents. Zero differs from a missing amount.
Redelivery keeps one row; conflicting observations keep separate rows. Resolver and
change references require the matching server, human and permit binding used by resolution
receipts. Evidence references, usage, private work fields and event payloads are not copied.
A saved resolution does not confirm an outside effect, settle money or release a hold.
Late records leave the call's original month and hold unchanged.

The existing budgets worker writes these rows in the checkpoint transaction. Replay
checks every comparison batch and replaces the tables together, without reactions or
event appends. [Accounting tests](../reconciliation/test/accounting.test.ts) cover mixed paging, duplicate delivery,
resolver identity, late evidence, bounded indexed reads, missing/locked tables,
old-version upgrades, grants, corruption beyond the first batch and replacement rollback.
Callers must check current finance access once after loading, including failed loads.
The server exposes it through the [saved effect API](../../../apps/server/README.robot.md#bounded-saved-effect-spending).
The reader itself grants no access and changes no settlement or hold.

## Current effect accounting

`readCurrentEffects` in `spending-pages.infra.ts` is internal. It takes a required global log
position, captured by its caller under the same data deadline, then reads 20 rows
by default or at most 50. One extra row determines `next`, the last returned original
reservation position. It selects explicit safe fields from `model_current_effects`,
ordered by silo and position. No event history, saved-effect scan or budget JSON is
loaded by a page. Missing tables or metadata, old versions, a checkpoint behind the
required position, a changed generation and expired reads refuse. All three queries
share one deadline, defaulting to two seconds. Callers must check current finance
access once after successful or failed loading. This helper grants no access.

Each permit has a fixed-size JSON record with safe accounting fields, two observed
amount extremes and the latest resolution outcome/amount. Evidence arriving before
a reservation is retained at position zero and omitted from pages. The projection
uses the effect stream identity, as `readEffect` does. It loads and updates only that
permit. Reservation order, payer, assistant and UTC date remain unchanged; budget and
effect positions report the latest applied records for that permit. Usage, private
work, evidence payloads and resolver details are absent. Page selection omits the
internal amount extremes and resolution fields too.

`currentEffectState` also supplies the detail read. A saved resolution without
settlement can still be pending. Conflicting amounts keep the outcome uncertain.
The projection writes zero to `heldCents` even for a pending call. A missing
confirmed charge has `settledCents: null`. A confirmed free call has zero.
Uncertainty records do not by themselves undo a recorded settlement. These states
never prove an outside action succeeded. Checkpoint and generation describe progress,
not an immutable snapshot across pages; later evidence can update the same row.

The budget projection checks each event against the Events catalogue before
reading references or amounts. The history and current tables use the same
checked report. A report's stream names the permit for its current status.
Only a matching server resolution, reservation, human and permit can identify
the person who resolved it.

The budget projection's apply function uses three database queries per reservation
or settlement. The runner still records receipts and checkpoints separately. One
indexed join reads the budget and the permit's earlier evidence. A second query saves the call.
The third saves the budget and current effect together, inside the runner's existing
transaction. TypeScript still validates the records and calculates all money and state.
Missing joined rows are distinguished from malformed saved JSON, which still refuses.
The query-count test retains early evidence and checks both the call and budget.
The paging test reads 213 calls two at a time and checks the rebuilt totals.

[Projections](../../projections/budgets/README.md) sets up the spending
indexes and reads the tables for comparison. Accounting applies the event and checks
the cost in cents.

Upgrade and shadow replay compare every 200-row batch and replace all four tables,
receipts and checkpoint together, retaining table objects and reader grants. Failed
replacement rolls back. Tests compare detail reads, two payers/assistants, old-month
holds, zero releases, late/conflicting settlement, duplicate delivery, paging, bounded
reads, missing/lagging/locked indexes, corruption after 200 rows and replacement failure.
Saved-effect volume checks separate verification from repair and upgrade, with a
60-second fixture limit for each case. Production reads still have two seconds.
Replay has only an event reader and starts no reactions or appends.

## Bounded current effect pages

`readCurrentEffects` accepts only a finite continuation query with a limit from 1 to 50.
It reads indexed rows for the configured silo and preserves reservation order. A page
returns only permit id, original position, payer, assistant, reservation time, exact held
and settled cents, state, conflict and the two saved effect positions. Missing amounts
remain null. Pending resolutions do not prove settlement. A disputed charge can
retain a reported amount.

The continuation binds the route, silo, limit, projection generation and last position.
It cannot be reused across routes, silos, limits or projection rebuilds. The server captures
progress once and shares the two-second deadline across capture and the bounded queries.
This reader never loads an event history, budget JSON or conversation. It does not append
events, settle, release or call an upstream service. Missing or unusable projections stay
unavailable.
