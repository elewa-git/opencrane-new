# Web access settings

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Administration](../../../README.md) › [Organisation permissions](../../README.md) › [Permission operations](../README.md) › Web access settings

**Controlling assistant web access**

Receive the verified member → **Ask Destinations to check the request** → Return the list and its position

Owners and admins choose which domains assistants may fetch through the organisation's
gateway. The handler here passes their request to Destinations, then returns the saved list
and the position of its latest change. That position lets a later edit show which version of
the list the admin reviewed.

## What it is responsible for

- Passes the member’s request to [Destinations](../../../../computers/destinations/README.md).
- Returns the saved domain list and the position of the latest change.

## Main files

| File | What it does |
| --- | --- |
| [domains.ts](domains.ts) | Handles the requests to read and save the list. |

## How it connects

[Settings](../models/access-routes.ts) supplies these operations to
[Requests](../../../requests/README.md), which checks the browser session.
Destinations checks current admin rights and saves the change only if the list
is still at the position supplied by the caller.
In the [Admin API tests](../../../../../apps/admin-api/test/README.md),
`approvedWebsiteWrite` also requires the Gateway to confirm that request.
[Isolation](../../../../isolation/network/egress/src/egress-domains.ts)
reads the current list and its saved position for the admin page and the gateway.
The [models library](../../../../models/README.md) checks access and uses the
saved list when the gateway admits a web connection. Settings are events in the
[event log](../../../../../GLOSSARY.md#event-log-event-store). Reading or replaying
settings never opens a connection.

Browse [the permission handlers](../README.md).

### Business logic

- A blank list sets no domain limit, but the gateway still checks access before it admits a
  web connection.
- Destinations saves an edit only if the caller has current admin rights and the list has
  not changed since the position they supplied.
- The extra Gateway confirmation for a website change is exercised only in the Admin API
  tests.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/tools/access/egress-domains.test.ts
```
