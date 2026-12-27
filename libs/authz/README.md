# Authz

[OpenCrane](../../README.md) › [Libraries](../README.md) › Authz

**Checking permission to use something**

Identify the caller → **Check their current access** → Return the access decision

## What this is

Access can change from one day to the next. Someone who read a conversation yesterday may
have been removed from it this morning. This check answers whether a person or assistant may
use something now, even while background updates are catching up.

## Where it fits

Server and Models ask for a decision before they act, while Ops applies saved access changes
to the permission service.

```mermaid
flowchart LR
  approver["Approver"] -.-> settings["OpenFGA settings"]
  server["apps/server<br/>protected requests"] -.-> authz["Permission checks, tool access and updates"]
  models["libs/models<br/>model and tool access"] -.-> authz
  ops["apps/ops<br/>background workers"] -.-> authz
  authz -.-> events["libs/event-store<br/>saved changes"]
  authz -.-> jobs["libs/handlers<br/>update jobs"]
  authz -->|checks and updates permissions| fga["OpenFGA<br/>permission service"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is current access confirmed?"} -->|Yes| yesPath["Let the request continue"]
  decision -->|No| noPath["Stop the request"]
```

- A protected request goes ahead only after a current access check, and it cannot proceed
  when the permission service is unavailable.
- Each applied change leaves a receipt, so a repeated delivery can recognise work that has
  already been done.
- A delayed job cannot restore access that a later change removed.
- The records that granted access are checked again just before a save, and a changed record
  stops the pending write.
- Operators can rebuild the permissions from the event log.

<details>
<summary>Technical details</summary>

Authz implements the [Permission domain](../../docs/architecture/areas.md#permission).
[Auth](../auth/README.md) identifies the caller. [People](../people/README.md)
owns membership and roles. [Server](../../apps/server/README.md) and
[Models](../models/README.md) use Authz to check whether an action may proceed.
The [main package](main/README.md) checks member and routine access in
[OpenFGA](../../GLOSSARY.md#openfga-permissions-service), the permission service.
[Checks](checks/README.md) covers the saved authority needed before a write.
[Grants](grants/README.md) covers model grants, and [Turns](turns/README.md)
matches a signed turn to its recorded request. The
[settings package](settings/README.md) checks which silo, permission store and
model a private service uses. [Tool access](tools/README.md) checks which changes
can safely occur between an agent’s approval and its use of a tool.

[Ops](../../apps/ops/src/worker.ts) uses the main package to apply saved changes to OpenFGA.
Each applied change has a receipt that identifies the event. Operators can
rebuild those permissions from the event log.

</details>

## What it is responsible for

- Apply saved changes to roles, participation and resource grants.
- Check whether a particular change has reached the permission service.
- Prevent a delayed job from restoring access that a later change removed.
- Report when the service cannot provide a reliable decision.

## Processes it handles

1. **An admin changes a person's role.** The worker reads the saved change,
   updates OpenFGA and records which change it applied. A repeat delivery can
   recognise that result.
2. **A member opens a protected page.** Server checks current access before
   returning the data. If OpenFGA is unavailable, the request cannot proceed.
3. **Access changes during a save.** The caller checks the records that granted
   access again before writing. A changed record stops the pending write.

## How to run or test it

Run from the repository root. The [membership event test](checks/test/member-state-types.test.ts)
checks the list of changes that can affect a permission decision. Integration tests cover
[event order](../../tests/integration/authz/order/README.md) and [routines](../../tests/integration/authz/routines/README.md).
Their shared services and Routine fixture are in the [test fixtures](../../tests/fixtures/authz/README.md).

```sh
nice -n 10 npm run typecheck -w @opencrane/authz
nice -n 10 npx vitest run libs/authz/checks/test/member-state-types.test.ts
```

Check whether confirming ownership can affect a membership decision. The result
is `true`. This lookup describes the event and grants no access.

```ts
import { memberStateTypes } from '@opencrane/authz-checks/member-state-types';

const affectsMembership = memberStateTypes.includes('member.ownership_confirmed');
```

## Where to read more

- [Permission model](main/model/README.md) describes the relationships OpenFGA checks.
- [Package contracts](main/README.robot.md) cover receipts, rebuilds and service failures.
- [The background jobs guide](../handlers/README.md) describes how permission updates reach the worker.
