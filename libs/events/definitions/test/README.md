# Event payload checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Event definitions](../README.md) › Event payload checks

**Testing event payload types**

Define shared payload types → **Run type checks on examples** → Accept valid catalogue inputs

These tests verify the payload shapes writers can send to the event catalogue, accepting
nested records and optional fields while rejecting top-level lists, functions, dates and
unsupported numbers. Named events still check their own rules separately. A failure means
runtime objects or unrepresentable values could slip past payload type checks.

## What it is responsible for

Keep runtime objects and top-level lists out of the event data. The catalogue
checks the requirements of each named event separately.

## Main files

[payload.test.ts](payload.test.ts) covers nested records and optional fields.
It also tries functions, dates and numbers that cannot be written directly as JSON.

## How it connects

Vitest supplies type assertions for [the event types](../src/definition.types.ts).
The TypeScript compiler checks both accepted and refused examples.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-definitions` and
`nice -n 10 npx vitest run libs/events/definitions/test` from the repository root.
