# Saved references for a private turn

## Saved Memory turns

Import `readRecordedContext` from `@opencrane/events-memory-context`. Give it the saved
JSON for one `agent.memory_context_recorded` event. It checks the full
event with `memoryContextRecordedEventSchema`, including the writer and
conversation. It returns the validated record with its defaults. A broken
JSON document raises `SyntaxError`. A rejected event raises `ZodError`.
This checks the record format. Callers still need the current permissions.

Use `MemoryContextRecord` from `@opencrane/events-memory-context/types`
for the data inside an already checked event.

Use `MemoryContextEventType`, `MemoryContextAction`, `MemoryDelivery`
and `MemoryContextReason` from `@opencrane/events-memory-context/values`
to select the event, action, delivery and reason. Keep the
[independent examples](test/README.md) separate from these definitions.

## Private turn records

`agent.memory_context_recorded` is a Server event on the conversation stream.
Reject a message above 16 KiB including the envelope. Reject a Computer
report even when it carries a valid list of facts. The `inputGeneration`
identifies one prepared set of facts. It grants no access to them.

- `prepared` starts with no loaded references.
- `loaded` carries initial input or references added by Recall. For Recall,
  `dispatchDigest` holds the signed `dispatch.permitDigest`. The `callDigest`
  covers the call id and input generation. Neither digest covers fact text.
- `invalidated` and `ended` carry a reason and no additions or bytes.

Limit a record to 32 additions, 20 for Recall, and three scope positions.
[Recorded facts](../../../memory/recorded-facts/README.robot.md) checks
the sequence and cumulative limits when reading the saved events.

## Tests

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/memory/test/recorded-context.test.ts`
for the registered example and envelope defaults, wrong sender, wrong
conversation and malformed input. Also run `nice -n 10 npm run check:events`
to compare the registry with the documented catalogue.
