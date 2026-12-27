# Admin API

[OpenCrane](../../README.md) › [Applications](../README.md) › Admin API

**Managing organisation permissions safely**

Receive a settings request → **Check session and role** → Show or save the setting

## What this is

Owners and administrators decide which models, tools and websites people and assistants may
use. Admin API checks their current role before it shows or saves these settings. It can run
on its own while the main web server is offline, although the live website still sends these
requests to Server.

## Where it fits

```mermaid
flowchart LR
  browser["Admin client"] -->|Session and request| api["Admin API"]
  api -->|Select operation| settings["Admin permissions"]
  settings -->|Find member after checking session| identities["PostgreSQL membership feed"]
  settings -->|Verify access| roles["Saved roles and OpenFGA"]
  settings -.->|Website permission in tests| gateway["Agent Gateway"]
  gateway -.->|Check current admin| approver["Approver"]
  settings -->|Conditional append| events["NATS JetStream"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the system in recovery?"} -->|Yes| yesPath["Allow authorised reads only"]
  decision -->|No| noPath["Allow authorised reads and changes"]
```

- Every request needs a valid session and a current role that allows it.
- During recovery, authorised members can still read settings but nobody can change them.
- Repeating a command returns the saved change only when the same member sends the same
  command id with the same choices.

<details>
<summary>Technical details</summary>

The [process](src/main.ts) opens its own connections to the existing event
store and PostgreSQL database. The [permission setter](src/permission-setter/README.md) accepts a browser
session for one organisation. It asks the [Admin libraries](../../libs/admin/README.md)
to identify the member and check their current role before reading or saving a setting.



The [installed Server](../server/src/server.ts) still hosts these routes.
The [chart](../../infra/package/chart/templates/admin-api.yaml) runs Admin API
in separate Pods behind a private Service. Web does not send traffic there yet.
The [deployment plan](../../ARCHITECTURE.md#application-responsibilities)
routes requests from ingress directly to Admin API once the gateway can check
the administrator's permission. The listener has no connection to Approver.

The [socket tests](test/permission-setter.test.ts) connect the [website client](src/permission-setter/website-client.ts)
to a private Agent Gateway. Both services check the other's certificate.
The installed routes still use their existing membership checks.

</details>

## What it is responsible for

Serve permission settings for a single installation. Keep changes closed during
recovery while allowing authorised reads. Leave connections to agents, tool
calls and budget settlement to their respective services.

## Processes it handles

1. Verify the organisation and silo before listening on loopback or the assigned Pod IP.
2. Check the session, browser origin for writes and the member's current authority.
3. Return a saved change when the same member repeats the same command.
4. Stop accepting requests and let existing requests finish before shutdown.

## How to run or test it

Run these commands from the repository root. The tests need Docker and
the local NATS binary. They open temporary loopback ports.

```sh
nice -n 10 npm run typecheck -w apps/admin-api
nice -n 10 npx vitest run apps/admin-api/test
```

To run against an existing development installation, supply its
[service settings](README.robot.md#process-settings) and a free local port.
Use `npm start -w apps/admin-api`. The service reports its port when ready.
Stop it with Ctrl+C.

## Folders

- [Source](src/README.md) describes the service boundary.
- [Tests](test/README.md) show how separate listeners see the same policy.

## Where to read more

Read the [listener contract](README.robot.md), the
[permission operations](../../libs/admin/permissions/README.md) and the
[deployment checks](../../docs/architecture/migration-plan.md#cross-replica-checks).
