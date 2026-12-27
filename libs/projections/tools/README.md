# Tool projections

An administrator can open the organisation register to see the tool
servers added to this installation and their last known state.

## What it is responsible for

Describe how the tool register reads stored details of each server.

## Main files

[Catalogue](catalogue/README.md) describes the columns returned for a
server and its tool choices.

## How it connects

[Main](../main/README.md) replays tool server events, reads the tables
and applies publication checks. [Protocol](../../protocol/tools/register/README.md)
defines the result the administrator can see.

## How to run or test it

Run the [register checks](catalogue/README.md#how-to-run-or-test-it).
