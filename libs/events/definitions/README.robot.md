# Event definition contract

## Inputs and output

Import `event` and the type `EventDefinition` from `@opencrane/events-definitions`.
Pass the event type, stream prefix, description, Zod data schema and example in order.
The [builder](src/definition.ts) returns those five values under `type`, `stream`,
`description`, `dataSchema` and `example`. The example has the schema's output type.

## Checks

The builder keeps the original example and schema. It does no parsing, registration
or storage. The [registry](../main/src/registry.ts) lists the definitions that
[the parser](../main/src/parse.ts) can use. Run the
[example checks](../main/test/generated-examples.test.ts) to exercise their validators.
