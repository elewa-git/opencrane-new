# Personal tool choices

A signed-in member can read and change their own choices for a published tool.
The server takes the member id from the session. It rejects extra query or body
fields, including another member id. Reads check current membership and tool access.
Writes also require the application’s origin and a short check of current access.
Replies use `Cache-Control: no-store`.

`GET /api/my/tools/:serverId/permissions` returns `rows`. Each row has `toolName`,
`mode` (`allow`, `ask`, `block` or `null`) and `sequence`. Null means the organisation default.
The normal projection worker updates this list after each saved event.

`POST` to the same address accepts `toolName`, `mode` (`allow`, `ask` or `block`),
`expectedSequence` and a UUID `commandId`. A successful reply has
`status: appended` and `sequence`. A new command with an old position returns 409.
A retry with the same command id returns its original saved result.

The command saves `permission.tool_mode_set` as one conditional event append.
It never writes the read table directly. Block prevents the tool being offered;
Ask offers it through the existing exact-action approval flow. The gateway also
checks the latest saved personal choice. Admin Block always wins, and the existing
person and assistant grants still apply. Admin Ask also keeps requiring approval,
even with a saved personal Allow. Saving Allow requires the current admin rule
to be Allow; otherwise it returns 409. Settings offers only Ask and Block.
The chat prompt offers Allow always when a personal Ask narrows an admin Allow.

Missing sign-in returns 401; wrong organisation, origin or access returns 403;
invalid input returns 400; an unavailable service returns 503. A save that cannot
be confirmed asks the person to reload before making another choice.
