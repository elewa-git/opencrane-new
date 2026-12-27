# Model Request and Decision Fixtures

[Model Request and Decision Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-requests-fixture/request` | [test/model-request.ts](test/model-request.ts) |
| `@opencrane/models-requests-fixture/spending` | [test/spending.ts](test/spending.ts) |
| `@opencrane/models-requests-fixture/decision` | [test/test-decision.ts](test/test-decision.ts) |
| `@opencrane/models-requests-fixture/admission` | [test/model-admission.ts](test/model-admission.ts) |
| `@opencrane/models-requests-fixture/private-chat` | [test/private-chat.ts](test/private-chat.ts) |

## Contract

- In-process `developmentReply` passes serialised bodies to the development stub with no socket
  and preserves write order for `readModelEvents`, while `startTestDecision` binds the decision
  handler to a disposable local port.
- Isolated `testSpending` uses a single-test writer with no competing process, and real session
  locks belong in Budget application tests.

Import `readModelEvents` and `send` directly from `@opencrane/models-requests-fixture/request`.
The `@opencrane/models-requests-fixture/private-chat` helper serves only the setup in
[private-plan-chats.ts](../../../apps/server/test/support/models/private-plan-chats.ts).

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-requests
```
