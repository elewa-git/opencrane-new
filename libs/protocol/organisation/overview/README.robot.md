# Organisation overview fields

Read the [package guide](README.md) first.
Use `overviewReplySchema` from `@opencrane/protocol-organisation-overview`.
Use `@opencrane/protocol-organisation-overview/types` for the checked page,
rows and sources. Use `@opencrane/protocol-organisation-overview/values`
for the actions, priorities, source names and source status values.

## Organisation overview

[Organisation overview](src/overview.ts) checks `GET /api/org/overview` for
each task and source, a string or null cursor and both menu fields. The
[overview values](src/overview-values.types.ts) name each supported priority,
source, action and status. Missing source dates fail the read. Dates supplied
as strings still need a valid time before Web can show a check as current.
Treat an unsupported [member role](../../../events/people/membership/README.md)
as absent. A missing or invalid read flag grants no links. The menu uses `readOwn`
for routines, `read` for other destinations and ignores management flags.
[Navigation](../../../../apps/web/state/navigation/organisation/organisation-pages.ts) decides
which links to show from the viewer and capabilities. The server still
checks each destination. [Reply tests](test/overview.test.ts) cover missing
menu fields, invalid cursors and unsupported task values.
