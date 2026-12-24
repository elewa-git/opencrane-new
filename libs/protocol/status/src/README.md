# Shared status names

Check a status before Web displays a saved result.

## What it is responsible for

Reject unrecognised service names while allowing an explicitly unconfirmed result.

## Main files

The [status validator](shared-state.ts) lists the permitted names.
Its [result type](shared-state.types.ts) describes a status after this check.

## How it connects

[Web](../../../../apps/web/src/app/core/presentation.types.ts) reads these choices
when it selects a notice. The service provides the message and any retry flag.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-status` at the root.
