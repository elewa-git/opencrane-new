# Personal tool messages

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Personal tool settings](../README.md) › Personal tool messages

**Choosing how an assistant may use a tool**

Pick a mode → **Check the command and saved row** → Display the member's setting

When a member changes a tool setting, the service needs one clear choice. The settings page
then needs a reliable saved result to display. These checks cover both the member's command
and the saved settings sent back.

## What it is responsible for

Restrict the command to a single choice and keep the last saved sequence with each row.

## Main files

[Permission checks](tool-permissions.ts) validate commands and replies.
[The command and row types](tool-permissions.types.ts) follow the same validation.

## How it connects

The server route identifies the caller and uses the command check, while the browser
displays the checked settings.

[Tool events](../../../../events/tools/permissions/README.md) supply the shared fields.
The [server route](../../../../../apps/server/src/integrations/access/tool-permissions.ts) checks the caller.

### Business logic

- Each command carries a single choice.
- Every saved row keeps its last recorded position, which shows how recent the setting is.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
