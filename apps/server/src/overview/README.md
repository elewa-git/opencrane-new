# Organisation overview

## What this is

This folder builds the short organisation overview for owners and admins. It brings
safe saved facts together so people can see what needs attention. A missing source
stays visible as unavailable.

## Where it fits

The server handles the request. The overview reads saved results from the same
read tables used by people, providers, integrations, spending and memory. A provider is
Ready only when both its connection and model checks passed for its current settings.
An admitted memory root stays unknown until a saved result exists.
Memory rows use random references so an admin cannot calculate whose personal
memory produced a status from the member list.
Routine rows use safe public references. Due and uncertain sends need a check;
skipped, missed and stopped work need attention. Only a finished run with
settlement evidence can show a dated clear result.

```mermaid
flowchart LR
  Server["Server<br/>handles requests"] -->|asks for rows| Overview["Overview<br/>safe attention"]
  Overview -.-> Choices["Protocol Organisation<br/>priorities and actions"]
  Overview -.-> Page["Admin Overview<br/>task order and cursor"]
  Overview -->|reads| People["People<br/>member state"]
  Overview -->|reads| Providers["Providers<br/>model checks"]
  Overview -->|reads| Integrations["Integrations<br/>tool state"]
  Overview -->|reads| Spending["Spending<br/>unresolved calls"]
  Overview -->|reads| Memory["Memory<br/>night records"]
  Overview -->|reads| Routines["Routines<br/>saved occurrences"]
```

## What it is responsible for

- Reads the [saved fields](routes.types.ts) needed for each task in small pages.
- Uses [Admin Overview](../../../../libs/admin/overview/README.md) to order the rows.
- Asks for a fresh first page if a changed result moves rows between pages.
- Checks current owner or admin access before sending rows.
- Shows gaps when a source is late or unavailable.

## Processes it handles

An owner or admin opens the overview. The server loads bounded rows, checks access
and sends safe links to the owning pages. The read starts no work.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/administration/org-overview.test.ts` for row rules.
The [server guide](../../README.md) explains how to run the service.

## Where to read more

- [Server entry points](../README.md)
- [README.robot.md](README.robot.md) records the request contract and limits.
- [Spending](../models/README.md) owns the call records shown here.
