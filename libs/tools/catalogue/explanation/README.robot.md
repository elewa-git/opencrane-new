# Tool access explanations

[Tool access explanations](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-catalogue-explanation/member-availability` | [src/member-availability.ts](src/member-availability.ts) |
| `@opencrane/tools-catalogue-explanation/explanation` | [src/tool-explanation.ts](src/tool-explanation.ts) |

## Contract

- `loadExplanation` shares one deadline across the membership, grant and policy checks.
- Policy history reads are bounded. The package refuses to explain a policy when rebuilding it
  would exceed the history limit.
- `extendToolAvailability` adds bounded explanations and does not present incomplete results as
  totals.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/catalogue/explanation
```
