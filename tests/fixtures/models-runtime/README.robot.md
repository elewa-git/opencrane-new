# Models Runtime Test Fixtures

[Models Runtime Test Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-runtime-fixture/catalogue` | [test/support/catalogue-evidence.ts](test/support/catalogue-evidence.ts) |
| `@opencrane/models-runtime-fixture` | [test/fixture.ts](test/fixture.ts) |
| `@opencrane/models-runtime-fixture/managed` | [test/managed-fixture.ts](test/managed-fixture.ts) |
| `@opencrane/models-runtime-fixture/native` | [test/native-allowance.ts](test/native-allowance.ts) |

## Contract

- `fixture`, `conversationHistoryFixture`, `reviewCatalogue`, `waitForModelGrants` and
  `isSettled` wire local NATS, PostgreSQL projections, authz and test Gateway processes while
  keeping Approver running when closing the post-Allow receiver.
- `managedFixture` supports provider selection, retirement and retry setup, `catalogueEvidence`
  and `toolEvidence` construct catalogue records, and `saveNativeAllowance` seeds allowances
  for saved-record tests that never write actor holds.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-runtime
```
