# Memory integration checks

## Changes to facts

Pass saved correction, removal and cleanup examples through `parseEventByType`
from `@opencrane/events/parse`. Reject a different scope, a skipped revision,
private replacement text or a cleanup result from the wrong worker. Earlier
correction and removal records remain readable.

## Context and review spending

Load examples with `getEventDefinition` from `@opencrane/events/event-lookup`.
Use the [context reader](../../../libs/events/memory/context/README.md) to
check the writer, conversation and saved thread. The
[nightly review](test/nightly-cap.test.ts) requires exactly 100 cents and an
integer in the published schema. The [allowance validator](../../../libs/events/memory/records/test/memory-maintenance.test.ts)
also runs independently of the registry.

## Verification

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/memory/test`.
All dependencies belong to the tests. The application image excludes the
suite and its package link.
