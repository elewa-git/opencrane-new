# Account and member examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Member accounts and directory](../README.md) › Account and member examples

**Managing member accounts**

Prepare an account example → **Test the member checks** → Fix misleading details

Someone opening Account should see their own details, and an administrator should be able to
trust a message that access has ended. These examples cover pending groups, private fields,
conflicting changes, removal receipts and accepted invitations. A failure could mean that
private information appears in a profile, or that a change is reported as complete without
enough evidence.

## What it is responsible for

Reject private fields in a profile and incomplete evidence of a completed change.

## Main files

- [Account](account.test.ts) checks group limits, pending groups and private fields.
- [Members](members.test.ts) checks pending access, conflicts and removal receipts.
- [Accepting an invitation](invitation-join.test.ts) checks session and join replies.

## How it connects

Contributors run these examples alongside the sign-in session check, without starting a web
service.

Vitest uses [member checks](../src/members.ts) alongside the
[Identity session](../../../identity/sessions/README.md) check. No HTTP service starts.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/people/members/test` at the root.
