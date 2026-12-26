# Registry checks

## Record data

Use `eventRegistry` from `@opencrane/events/registry` to check every definition
and `getEventDefinition` from `@opencrane/events/event-lookup` for named examples.
Call `dataSchema.safeParse` on the example first. Extra fields must fail. For a
malformed amount or private field, check which field the validator rejected.
The [parser tests](../../../libs/events/main/test/parse.test.ts) cover complete
event envelopes, subjects and writers separately.

## Named and nested fields

Check the input JSON Schema before Zod removes any undeclared field. Inspect
nested properties for open objects, missing constraints and private field names.
Amount fields end in `Cents` and require non-negative integers. Keep deliberately
invalid schemas in the tests so a check that misses a field fails the suite.
Represent an unconstrained field by the empty JSON Schema object. For a record,
list, tuple or union put that object at the position of the unchecked value.
For an optional field, omit its name from the required list. The privacy tests
use those inputs to check for missing constraints without accepting arbitrary
values in a typed validator.

## Verification

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test` from the root.
[CI](../../../.github/workflows/ci.yml) also selects the privacy tests when a
change touches only documentation. The private workspace has development
dependencies only. Production installations exclude its code and npm link.
