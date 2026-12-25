# Account and member examples

Check the details a member or an administrator can rely on after opening a page.

## What it is responsible for

Reject private fields in a profile and incomplete evidence of a completed change.

## Main files

- [Account](account.test.ts) checks group limits, pending groups and private fields.
- [Members](members.test.ts) checks pending access, conflicts and removal receipts.
- [Accepting an invitation](invitation-join.test.ts) checks session and join replies.

## How it connects

Vitest uses [member checks](../src/members.ts) alongside the
[Identity session](../../../identity/sessions/README.md) check. No HTTP service starts.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/people/members/test` at the root.
