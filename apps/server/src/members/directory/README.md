# Member directory

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Members](../README.md) › Member directory

**Managing people in an organisation**

Person joins → **Review their access** → Change role or remove

Before changing someone's role or removing them, an administrator needs to see what that
person can use. The directory shows the people in the installation and the effect a removal
would have.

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

The website shows these details in People and groups, and background workers apply any saved
change.

[Member replies](../shared/README.md) send refusal and availability statuses to the browser.

[Server](../../server.ts) registers the routes. [People](../../../../../libs/people/main/src/membership/README.md)
checks the recorded membership and owns changes. The directory uses the
PostgreSQL read tables and asks [Authz](../../../../../libs/authz/main/README.md)
whether OpenFGA has applied a recent admission. [Ops](../../../../ops/README.md)
applies saved changes in the background.

### Business logic

```mermaid
flowchart TD
  decision{"Can the caller manage members?"} -->|Yes| yesPath["Show management details"]
  decision -->|No| noPath["Show only a header"]
```

- Members see only a small header for another person.
- Email, groups and access records require current management permission.
- When a recent join is still being applied, the browser is told when to try again.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/members/ apps/server/test/people/inventory/`.
