# Model usage contracts

## HTTP replies

Import the [validators](src/model-usage.ts) from `@opencrane/protocol-models-usage`.
The [table store](../../../../apps/web/state/models/providers/table/model-table.store.ts)
reads both replies. These checks make no requests or access decisions.

- `modelBindingsSchema` checks `rows` from
  `GET /api/org/providers/:providerId/bindings`. Each row must pass `modelBindingSchema`.
- `modelAssistantsSchema` checks `rows` from `GET /api/assistants`. Each row
  includes `assistantId` and may include `name`. Both fields are strings when present.

## Row fields

A model choice requires string fields `dependantId`, `task` and `model`.
The [provider event contract](../../../events/models/providers/src/choices.ts)
defines `kind` as `assistant` or `silo_default` and `state` as `active` or `paused`.
The `assistantCount` field is a non-negative integer. The table can read a row
without a saved position. [Chat setup](../chat-default/README.robot.md)
checks positions separately.

Additional fields on a binding or assistant row must pass
[`messageJsonSchema`](../../json/README.robot.md). The
[message field tests](../../connection/checks/test/message-fields.test.ts) check nested JSON,
including a field named `__proto__`, and reject values that JSON cannot represent.

## Verification

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-models-usage`.
Run `nice -n 10 npx vitest run libs/protocol/models/usage/test libs/protocol/connection/checks/test/message-fields.test.ts`.
The [table tests](../../../../apps/web/src/app/features/models/providers/table/model-table.component.spec.ts)
check what Web shows when assistant details are incomplete.
