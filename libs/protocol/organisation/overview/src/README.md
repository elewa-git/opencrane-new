# Overview fields and menu permissions

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Organisation messages](../../README.md) › [Organisation overview replies](../README.md) › Overview fields and menu permissions

**Running an organisation**

Receive the overview page → **Check each field** → Display the permitted links

The overview page mixes tasks, dates, source names and permissions, and any of them could
arrive damaged. These files check each part before the browser shows a task link. One faulty
permission leaves the other valid links available.

## What it is responsible for

Check the page cursor, task values, source names, dates as text and individual read flags.

## Main files

- [Reply check](overview.ts) keeps a malformed permission from hiding other valid links.
- [Choices](overview-values.types.ts) name the actions, priorities, sources and their status.
- [Types](overview.types.ts) describe a page, row or source after the check.

## How it connects

The website uses the checked page and the viewer's role to decide which links to display.

Use the [member role](../../../../events/people/membership/README.md) to recognise the viewer.
[Web](../../../../../apps/web/state/organisation/README.md) decides which links to display.

### Business logic

```mermaid
flowchart TD
  decision{"Is this permission well formed?"} -->|Yes| yesPath["Use its read setting"]
  decision -->|No| noPath["Hide only that link"]
```

- Each read permission is checked separately, so a malformed one affects only its own link.
- Tasks and sources must use the supported actions, priorities, names and statuses.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-organisation-overview` at the root.
