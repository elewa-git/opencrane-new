# History examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Record messages](../../README.md) › [Change history](../README.md) › History examples

**Reviewing what happened in an organisation**

Save a decision or result → **Test the history replies** → Show recorded evidence to members

History should separate recorded facts from claims the website cannot safely show. These
tests cover who acted, role changes, maintenance links and allowances, charges and missing
observations. A failure could mean that an older reply no longer opens, a private detail
gets through or a saved choice is confused with a later accounting result.

## What it is responsible for

Protect older replies, separate a saved choice from the latest accounting
result and reject private details.

## Main files

- [Actor examples](audit-actor.test.ts) check identities, filters and pages of role changes.
- [Maintenance examples](audit-maintenance.test.ts) check the link and allowance.
- [Resolution examples](audit-resolution.test.ts) check amounts and missing observations.

## How it connects

The tests run example messages through the history checks without a server, database or
signed-in account.

Vitest checks example messages with the [history schemas](../src/audit.ts).
It needs no server, database or signed-in account.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/history/test` at the root.
