# Shared status names

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Shared status messages](../README.md) › Shared status names

**Checking an integration**

Service sends a result → **Match its status name** → Web selects a notice

A screen can explain a saved result only if it understands the status that came with it. The
check here compares the name in a reply with the permitted names. An unfamiliar name is
refused, so it is not shown as though it were understood.

## What it is responsible for

Reject unrecognised service names while allowing an explicitly unconfirmed result.

## Main files

The [status validator](shared-state.ts) lists the permitted names.
Its [result type](shared-state.types.ts) describes a status after this check.

## How it connects

Web reads these choices when it selects a notice, while the service provides the message and
any retry flag.

[Web](../../../../apps/web/src/app/core/presentation.types.ts) reads these choices
when it selects a notice. The service provides the message and any retry flag.

### Business logic

- Unrecognised service names are rejected.
- A result may be explicitly marked as unconfirmed, which keeps an uncertain outcome
  visible.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-status` at the root.
