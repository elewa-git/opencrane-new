# Hosted admission source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Hosted tool admission protocol](../README.md) › Hosted admission source

## Purpose

Holds the TypeScript source for `@opencrane/protocol-tools-hosted`, defining the strict Zod schema for hosted tool admission records.

## Main files

- [admission.ts](./admission.ts) exports `hostedAdmissionSchema`, combining `hostedImageCheckedSchema.shape` from `@opencrane/events-tools-images` with `queuedAt`, the five-value `status` enum, and an optional `checks` field inside `z.strictObject`.

## Boundaries

Owns the hosted admission schema definition and its status enum values. Image inspection, persistence, HTTP routing, and capture workflows live in the consuming packages.

## Callers

Consumed via `@opencrane/protocol-tools-hosted` by `apps/server/src/integrations/routes.ts` for reply parsing, and by `apps/ops/src/dispatcher/images/image-walk.ts`, `libs/tools/hosted/admission`, and `libs/tools/hosted/capture` for status literals and inferred types.

## Verification

This package has no tests. Run the workspace typecheck from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/hosted
```

## Linked files

- [admission.ts](./admission.ts)
- [Package overview](../README.md)
- [Technical guide](../README.robot.md)
