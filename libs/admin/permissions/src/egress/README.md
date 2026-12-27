# Web access settings

This folder lets owners and admins choose which domains assistants may fetch
through the organisation’s gateway. A blank list allows every domain.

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

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/tools/access/egress-domains.test.ts
```
