# Overview fields and menu permissions

Give the browser a checked page before it shows task links.

## What it is responsible for

Check the page cursor, task values, source names, dates as text and individual read flags.

## Main files

- [Reply check](overview.ts) keeps a malformed permission from hiding other valid links.
- [Choices](overview-values.types.ts) name the actions, priorities, sources and their status.
- [Types](overview.types.ts) describe a page, row or source after the check.

## How it connects

Use the [member role](../../../../events/people/membership/README.md) to recognise the viewer.
[Web](../../../../../apps/web/state/organisation/README.md) decides which links to display.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-organisation-overview` at the root.
