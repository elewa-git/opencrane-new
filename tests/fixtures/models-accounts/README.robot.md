# Model Account Connection Fixtures

[Model Account Connection Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-accounts-fixture/publication` | [test/connection-publication.ts](test/connection-publication.ts) |
| `@opencrane/models-accounts-fixture/release` | [test/connection-release.ts](test/connection-release.ts) |
| `@opencrane/models-accounts-fixture/consent` | [test/consent-waits.ts](test/consent-waits.ts) |
| `@opencrane/models-accounts-fixture/oauth-selection` | [test/oauth-selection.ts](test/oauth-selection.ts) |

## Contract

- Populates local broker and event store state through helpers such as `publishServer`,
  `seedKeyAssistant` and `oauthSelectionFixture`.
- Callers must supply an active local event store or custody context for helpers that record
  revisions, revocations or refresh choices.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-accounts
```
