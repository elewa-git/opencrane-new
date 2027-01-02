# Computer turn contracts

## Start records

Import `computerTurnStartedDataSchema` from `@opencrane/events-computers-turns`.
A chat turn records the Computer, conversation, assistant, turn, thread and requester.
A delegated task has its own child turn and thread, distinct from its parent.
A provider requires a model and the saved binding. An earlier turn can omit both.

## Closure records

Import `computerTurnClosedDataSchema` from the same package. A chat turn can
complete or fail. It may lack the thread ID on closure. A delegated turn uses
the delegation outcome. Only the Server writer may record these changes.
The [parser](../../main/src/parse.ts) checks the surrounding event.

## Verification

Run the [delegation checks](../../../../tests/events/computers/test/delegation.test.ts)
for forged writers and earlier records. The
[provider checks](../../../../tests/events/budgets/test/provider-turn-validation.test.ts)
compare both turn records and a spending reservation.
