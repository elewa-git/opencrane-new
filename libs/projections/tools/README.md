# Tool projections

Members can ask for a tool and read the reply.
An administrator can open the organisation register to see the tool
servers added to this installation and their last known state.

## What it is responsible for

Keep a list of member requests. Prepare the source and status labels
that the tool register can show for each server.

## Main files

[Add-on requests](addons/README.md) keeps the member list and review queue
up to date from saved requests and decisions.

[Catalogue](catalogue/README.md) describes the saved columns and turns
them into a source label, a version and a report of the last change.

## How it connects

[Main](../main/README.md) replays tool server events, reads the tables
and applies publication checks. [Protocol](../../protocol/tools/register/README.md)
defines the result the administrator can see. [Server](../../../apps/server/src/integrations/requests/README.md)
checks current access before returning requests or replies.

## How to run or test it

Run the [request list checks](addons/README.md#how-to-run-or-test-it)
and the [register checks](catalogue/README.md#how-to-run-or-test-it).
