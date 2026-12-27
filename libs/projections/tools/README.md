# Tool projections

An administrator can open the organisation register to see the tool
servers added to this installation and their last known state.

## What it is responsible for

Prepare the source and status labels that the tool register can show for each server.

## Main files

[Catalogue](catalogue/README.md) describes the saved columns and turns
them into a source label, a version and a report of the last change.

## How it connects

[Main](../main/README.md) replays tool server events, reads the tables
and applies publication checks. [Protocol](../../protocol/tools/register/README.md)
defines the result the administrator can see.

## How to run or test it

Run the [register checks](catalogue/README.md#how-to-run-or-test-it).
