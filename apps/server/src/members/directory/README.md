# Member directory

Show the people in this installation. Administrators can inspect access,
change roles and review the consequences of removing a member.

## What it is responsible for

Limit a member's view of another person to a header. Check current management
permission before showing email, group membership or access records. When
a recent join is still being applied, tell the browser when it can try again.

## Main files

- [Directory reads](read-routes.ts) prepare a page of members, a header
  or the details a manager needs.
- [Access and departure](inventory-routes.ts) check what a member can use
  and which access a removal would end.
- [Commands](role-routes.ts) handle role changes, removals and receipts.
- [Read failures](read-failure.ts) classify errors for the directory and
  [account](../../onboarding/account.ts) without logging private details.

## How it connects

[Member replies](../shared/README.md) send refusal and availability statuses to the browser.

[Server](../../server.ts) registers the routes. [People](../../../../../libs/people/main/src/membership/README.md)
checks the recorded membership and owns changes. The directory uses the
PostgreSQL read tables and asks [Authz](../../../../../libs/authz/main/README.md)
whether OpenFGA has applied a recent admission. [Ops](../../../../ops/README.md)
applies saved changes in the background.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/members/ apps/server/test/people/inventory/`.
