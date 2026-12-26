# History examples

These examples check the difference between a fact and a claim the website
cannot safely show.

## What it is responsible for

Protect older replies, separate a saved choice from the latest accounting
result and reject private details.

## Main files

- [Actor examples](audit-actor.test.ts) check identities, filters and pages of role changes.
- [Maintenance examples](audit-maintenance.test.ts) check the link and allowance.
- [Resolution examples](audit-resolution.test.ts) check amounts and missing observations.

## How it connects

Vitest checks example messages with the [history schemas](../src/audit.ts).
It needs no server, database or signed-in account.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/history/test` at the root.
