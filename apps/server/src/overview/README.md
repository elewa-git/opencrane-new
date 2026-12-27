# Organisation overview

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Organisation overview

**Running an organisation day to day**

Services save their results → **Check what needs attention** → Open the page responsible

## What this is

An owner or admin may need to spot a failed provider check and an unresolved AI call on the
same morning. This overview gathers saved results like these into one short list. Each row
leads to the page where the person can look further.

## Where it fits

The website requests the overview from Server, which reads saved results about people,
providers, integrations, spending and memory, along with any routine records.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the source available?"} -->|Yes| yesPath["Show its saved result"]
  decision -->|No| noPath["Show it as unavailable"]
```

- Current owner or admin access is checked before any rows are sent.
- Late or missing sources stay visible as unavailable, and admitted memory work stays
  unknown until a result is saved.
- Due or uncertain routine sends need a check, while skipped, missed and stopped work needs
  attention.
- Showing routine records does not mean scheduled routines are generally available.
- If results move between pages, the reader is asked to start again, and opening the
  overview starts no work.

<details>
<summary>Technical details</summary>

The server handles the request. The overview reads saved results from the same
read tables used by people, providers, integrations, spending and memory. A provider is
Ready only when both its connection and model checks passed for its current settings.
An admitted memory root stays unknown until a saved result exists.
Memory rows use random references so an admin cannot calculate whose personal
memory produced a status from the member list.
Routine rows use safe public references. Due and uncertain sends need a check;
skipped, missed and stopped work need attention. Only a finished run with
settlement evidence can show a dated clear result.

</details>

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
