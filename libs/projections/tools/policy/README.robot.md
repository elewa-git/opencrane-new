# Tool availability policy

[Tool availability policy](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-tools-policy` | [src/tool-policy.ts](src/tool-policy.ts) |
| `@opencrane/projections-tools-policy/review` | [src/tool-review.logic.ts](src/tool-review.logic.ts) |

## Contract

- `applyToolPolicy` applies one recorded change at the stream position supplied by the caller,
  starting from `emptyToolPolicy`.
- A publication request waits for its receipt. The review must be current at both timestamps
  before the matching publication is enabled.
- Hosted tool definitions are rejected unless the Models worker recorded them. An image check
  that starts or finishes requires a new admission.
- `reviewedToolChoices` returns every reviewed mode, or null when any tool, revision or digest does
  not match. The review command calls it before saving.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/tools/policy
nice -n 10 npx vitest run libs/projections/tools/policy/test
```
