# Register reply checks

Validate the server list before an administrator sees it.

## What it is responsible for

Keep each reply strict. Treat an unread tool count separately from a count of zero.

## Main files

The [register validators](integrations.ts) check rows, complete lists and refusals.
The [availability check](availability.ts) describes the policy before an assistant asks to use it.
The [response types](integrations.types.ts) describe the checked output.

## How it connects

[Shared status](../../../status/src/README.md) supplies the permitted result names.
The [Web reader](../../../../../apps/web/state/tools/register-api.ts) checks the full reply.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-register` at the root.
