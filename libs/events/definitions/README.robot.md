# Event definition contract

## Inputs and output

Import `event` from `@opencrane/events-definitions`. Import the
[`EventDefinition` type](src/definition.types.ts) from `@opencrane/events-definitions/types`.
Writers that handle more than one event can take `EventPayload` from the same
module. The outer value must be a record. It can contain strings, numbers,
booleans, null, lists or nested records. Optional fields may be undefined.
Keep the event-specific parser at the write boundary. It checks required
names, limits and the meaning of each field.

A reader that looks up an event by name gets an `EventPayload` from the
example and from a successful data check. [Envelope](../envelope/README.md)
uses the same type for saved data. A reader with the specific schema also
sees its field types.

Pass the event type, stream prefix, description, Zod data schema and example in order.
The [builder](src/definition.ts) returns those five values under `type`, `stream`,
`description`, `dataSchema` and `example`. The example has the schema's output type.

## Sample data

Import `DIGEST_EXAMPLE` from `@opencrane/events-definitions/example` for a
catalogue example that needs 64 hexadecimal digits. Real events must use
the digest of their own content.

## Checks

The builder keeps the original example and schema. It does no parsing, registration
or storage. The [registry](../main/src/registry.ts) lists the definitions that
[the parser](../main/src/parse.ts) can use. Run the
[example checks](../../../tests/events/registry/test/generated-examples.test.ts) to exercise their validators.
