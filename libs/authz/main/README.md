# Authz (permissions)

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Authz](../README.md) › Authz (permissions)

**Controlling resource access**

Receive the identified caller → **Check permissions and recent changes** → Return the access answer

## What this is

After sign-in identifies a person or assistant, OpenCrane must still decide whether they may
read a chat, use a tool or manage a routine. A saved change can affect access before
background work has updated OpenFGA, the service that stores permissions. This library
therefore checks both OpenFGA and the relevant saved history, and gives the calling service
an answer.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>chat requests"] -.->|checks assistant access| authz["libs/authz/main<br/>permission checks and updates"]
  models["libs/models<br/>AI access rules"] -.->|checks resource access| authz
  ops["apps/ops<br/>background workers"] -.->|runs permission updates| authz
  authz -->|checks and updates permissions| fga["OpenFGA<br/>permission service"]
  authz -.-> store["libs/event-store<br/>saved access changes"]
  authz -.-> events["libs/events<br/>event definitions"]
  authz -.-> handlers["libs/handlers<br/>job registration"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does OpenFGA confirm access?"} -->|Yes| yesPath["The caller completes its other access checks"]
  decision -->|No| noPath["The caller refuses the request"]
```

- People named in a side chat get access to it, but that access does not let them manage its
  participants.
- Routine owners can manage their routines, while current admins can read only the metadata
  and not the private instructions.
- Delayed or repeated events cannot restore access that was removed, and access is refused
  when OpenFGA cannot give a reliable answer.

<details>
<summary>Technical details</summary>

Checks and updates who may use OpenCrane resources.
[Auth](../../auth/README.md) identifies the caller. This package checks
whether that caller may act, for example whether a member may use a
particular assistant.

[Authz](../README.md) implements the [permission checks](../../../docs/architecture/areas.md#permission)
used by [Server](../../../apps/server/src/chat/commands/personal-chat-setup.ts) and
[Models](../../models/decisions/native-delegation/src/native-call-check.ts). A saved change to
membership can affect access before background work finishes. The checks
use the event history and the record of changes already applied to
[OpenFGA](../../../GLOSSARY.md#openfga-permissions-service).

[Ops](../../../apps/ops/src/worker.ts) runs the
[permission update](src/members.ts) as a background job. It copies changes
from the event log into OpenFGA. Operators can rebuild the permission
records from that history.
[Server recovery tests](../../../apps/server/test/conversations/children/recovery/child-recovery.test.ts)
use the [OpenFGA client](src/client.ts) to check what happens while a saved
change is still waiting for permission updates.

</details>

## What it is responsible for

- Turn saved membership, ownership, conversation, group and access changes into
  permission records.
- Answer whether a person, assistant or group may use a resource. The desktop viewer
  asks whether the person can read the chat.
- Grant ownership only after the member record confirms the appointment.
- Give the people named in a side conversation, a child chat started from another
  chat, access to it. Keep its creator's permission to manage participants separate.
- Refuse access when OpenFGA cannot give a reliable answer.
- Let connection checks distinguish a permission-service outage from a missing
  applied change. Keep existing yes-or-no receipt checks available to other callers.
- Keep delayed or repeated events from restoring access that was removed.
- Rebuild permissions in a fresh OpenFGA store from the saved history.
- Give routine owners management permission and current admins metadata access only.
  Retired routines keep permitted metadata readers, but cannot be managed.
  Retirement reads the saved owner even when earlier permission jobs arrive late.

Other Authz packages own these related checks.

- [Turns](../turns/README.md) matches a signed turn to the recorded request and the
  computer that started it. A scheduled turn must still have the same owner, payer
  and permission to run.
- [Grants](../grants/README.md) checks the latest model grants for a person, assistant
  or team. It reads earlier references using the
  [original conversion](../../events/grants/src/legacy-identifier.ts). It also checks each
  [catalogue inspection](../../events/tools/catalogue/README.md) before a pending tool
  request continues.
- [Checks](../checks/README.md) rechecks saved authority before a write and lists the
  membership changes that can affect a pending access check.

## Processes it handles

1. **A person's access changes.** A worker passes the saved
   [event](../../../GLOSSARY.md#event) to this library.
   It updates OpenFGA and records which event it applied, so a repeated job cannot
   apply the change twice.
2. **A protected request arrives.** The server or models process asks whether the
   person, assistant or group has access. The request proceeds only when OpenFGA
   confirms it and the caller's other access checks pass.
3. **A routine is checked.** Saved ownership and membership must agree with permission
   records and their receipts. Admin metadata access gives no private instructions,
   management or execution rights.
   Repeated completion records must match the original run. They keep its first outcome,
   even after another run finishes. Routine claims use the same history check.
   Failed history still checks read permission. Non-readers receive a refusal and
   permitted readers receive unavailable. Incomplete history never grants access.
   A completed membership read that shows removal keeps its refusal, even when
   ownership history is unavailable.
   The result distinguishes failed history from an unavailable permissions service,
   so retirement can report broken records only to permitted readers.
   A writer can load history first, then check permissions within its short write limit.
   It must refuse if the saved access records have changed before append.
4. **A person rejoins a chat.** Their permission to read is restored. In ordinary
   chats, rejoining restores messages from the new join. In shared child chats,
   an explicit invitation releases the whole shared history.
5. **An operator rebuilds permissions.** The library reads the event history into
   a new OpenFGA store. Readers and workers switch to it together before resuming.

## How to run or test it

Tests can create a store and its permission handler together with `permissionStore`
from `@opencrane/authz-fixture`. The [test fixtures](../../../tests/fixtures/authz/README.md)
also hold the shared Routine fixture. The first command below runs the tests in every
Authz package.

```sh
nice -n 10 npm test -- libs/authz
nice -n 10 npm run typecheck -w libs/authz/main
```

The tests start their own services and use an exact Linux amd64 OpenFGA image.
Docker must be running.
The [technical notes](README.robot.md#real-service-tests-and-licences) list what they need.
The [dependency audit notes](../../../docs/process/npm-audit.md) record security
updates for the OpenFGA client used by this library.

This example checks whether a person is an admin. The store and model ids
come from the existing OpenFGA setup:

```ts
import { memberAuthorisation } from '@opencrane/authz/members';

const storeId = 'existing-store-id';
const authorizationModelId = 'existing-model-id';
const authorisation = memberAuthorisation({
  silo: 'acme',
  apiUrl: 'http://127.0.0.1:8080',
  storeId,
  authorizationModelId,
});
const decision = await authorisation.check('alice', 'admin');
```

## Folders

| Folder | What it does |
| --- | --- |
| [model](model/README.md) | Describes who may use each kind of OpenCrane resource. |

## Where to read more

- [Implementation](src/README.md), [tests](test/README.md) and [other libraries](../../README.md).
- [README.robot.md](README.robot.md): permission rules, retries, rebuilding and test setup.
- [The models library](../../models/README.md) uses these checks for AI calls and tool rules.
- [The glossary](../../../GLOSSARY.md#openfga-permissions-service) explains OpenFGA.
