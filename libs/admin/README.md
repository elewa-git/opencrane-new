# Administration

[OpenCrane](../../README.md) › [Libraries](../README.md) › Administration

**Managing an organisation's settings**

Member asks about a setting → **Confirm who is asking** → Check their current permission

## What this is

An organisation needs a say in which models, tools and websites its assistants can use. A
signed-in member can ask to review those settings or change them, if they have permission.
An owner could check who has been granted a particular model, for example.

## Where it fits

Server and the separate Admin API call these operations and return the settings, or a
deliberately limited error, to the person who asked.

[Server](../../apps/server/README.md) hosts the installed organisation settings routes.
[Admin API](../../apps/admin-api/README.md) runs the same operations on a separate local port.
[The Requests package](requests/README.md) checks the browser session with
[Auth](../auth/README.md). It uses the membership feed supplied by the host to
identify the caller. [Permissions](permissions/README.md) supplies the operations for model and tool grants
and the list of allowed web destinations.
[Overview](overview/README.md) orders the tasks Server reads for an administrator.

```mermaid
flowchart LR
  server["apps/server<br/>organisation settings"] -.-> handlers["libs/admin/permissions<br/>settings operations"]
  server -.-> page["libs/admin/overview<br/>task order and cursor"]
  api["apps/admin-api<br/>local listener"] -.-> handlers
  handlers -.-> permissions["libs/admin/requests<br/>browser and member checks"]
  permissions -.-> auth["libs/auth<br/>signed-in session"]
  permissions -.-> people["libs/people<br/>membership and access"]
  permissions -.-> models["libs/models<br/>grant errors"]
```

### Business logic

```mermaid
flowchart TD
  decision{"May this member manage the setting?"} -->|Yes| yesPath["Let the request continue"]
  decision -->|No| noPath["Refuse with limited detail"]
```

- Every request must match a signed-in member of the right organisation and installation,
  and the operation then checks that member's current permission.
- A request to change web access must come from the configured site and pass the permission
  check before the new list is recorded in the event log.
- The task overview keeps one task per record, reports sources that are still catching up
  and refuses to continue a page once the results have changed.
- Viewing or changing a setting never calls a model or tool.
- Saved rules are applied later, when an assistant makes a call.

## What it is responsible for

- Order overview tasks and reject a continuation after the results change.
- Check which organisation, installation and member a browser request belongs to.
- Keep one set of request checks for model, tool and web settings.
- Limit what a caller learns from an unsuccessful request.

## Processes it handles

**An administrator checks tasks.** Server reads the saved results from
each source. Overview sorts them, keeps one task per record and reports
which sources are still catching up. Server checks access before sending the page.

**An owner checks access.** The browser asks for the saved grants on a model.
Request checks identify the member. The model operation checks their current
role before returning the grants.

**An administrator changes web access.** The route checks that the request
came from the configured site. The web settings operation checks permission and
records the new list in the event log.

The Agent Gateway applies the saved rules when an assistant makes a call.
Viewing or changing a setting never calls a model or a tool.

## How to run or test it

From the repository root, check the routes with an isolated browser session.

```sh
nice -n 10 npm run typecheck -w @opencrane/admin-requests
nice -n 10 npx vitest run libs/admin/requests/test
```

## Folders

- [Permissions](permissions/README.md) checks privileges and applies the requested setting.
- [Requests](requests/README.md) owns the request checks and public error replies.

## Where to read more

- [The permission contract](requests/README.robot.md) lists the checks in order.
- [Web destinations](../computers/destinations/README.md) describes the saved list.
- [Models](../models/README.md) explains how an assistant's call is checked.
