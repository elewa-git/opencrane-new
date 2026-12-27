# Tool projections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Projections](../README.md) › Tool projections

**Getting a tool for your organisation**

Ask for a tool → **Record the request and reply** → Read the decision

Members need somewhere to follow a tool request after sending it. Administrators need to see
which tool servers have been added to their installation and the last known state of each.
Both views are prepared from saved changes.

## What it is responsible for

Keep a list of member requests. Prepare the source and status labels
that the tool register can show for each server. Keep the register, current tool policy,
members' saved choices and the latest state of each tool run up to date.

## Main files

[Add-on requests](addons/README.md) keeps the member list and review queue
up to date from saved requests and decisions.

[Catalogue](catalogue/README.md) describes the saved columns and turns
them into a source label, a version and a report of the last change.

[Register](register/README.md) updates the tool register and its publication history.

[Policy](policy/README.md) works out the current tool policy from saved registrations, reviews and publication records.

[Permissions](permissions/README.md) keeps each member's current choice for each tool.

[Instances](instances/README.md) keeps the latest state of each personal tool run.

## How it connects

Server checks current access before returning requests or replies, while the register package
prepares the publication status for the administrator's register.

[Main](../main/README.md) replays saved events in order. [Register](register/README.md) keeps
the tool register and publication history. [Protocol](../../protocol/tools/register/README.md)
defines the result the administrator can see. [Server](../../../apps/server/src/integrations/requests/README.md)
checks current access before returning requests or replies.

### Business logic

- Requests and decisions keep both the member's list and the review queue up to date.
- Each registered server gets a source label, a version and a report of its last change.

## How to run or test it

Run the [request list checks](addons/README.md#how-to-run-or-test-it)
and the [register checks](catalogue/README.md#how-to-run-or-test-it).
