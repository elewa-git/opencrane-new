# Company tool accounts

[Company tool accounts](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-credentials-company/bearer` | [src/company-bearer.ts](src/company-bearer.ts) |
| `@opencrane/tools-credentials-company/company-opt-in` | [src/company-opt-in-fold.ts](src/company-opt-in-fold.ts) |
| `@opencrane/tools-credentials-company/selection` | [src/company-selection.ts](src/company-selection.ts) |

## Contract

- `foldCompanyOptIn` only rebuilds the saved choice from its event stream. The command that
  records the choice belongs to Accounts company.
- `saveCompanyBearerConnection` stages privately and saves one reference. A retry finds the
  original command, so it cannot create a second generation.
- `foldCompanyConnection` rebuilds ownership and custody metadata without granting account use.
- `companySelectionFacts` needs verified account evidence. A missing profile or a history read
  alone cannot prove readiness.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/company
```
