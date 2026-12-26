# Personal tool messages

Check the command a member sends and the saved settings the browser displays.

## What it is responsible for

Restrict the command to a single choice and keep the last saved sequence with each row.

## Main files

[Permission checks](tool-permissions.ts) validate commands and replies.
[The command and row types](tool-permissions.types.ts) follow the same validation.

## How it connects

[Tool events](../../../../events/tools/permissions/README.md) supply the shared fields.
The [server route](../../../../../apps/server/src/integrations/access/tool-permissions.ts) checks the caller.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
