# Personal tool call preparation types

[Personal tool call preparation types](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-credentials-personal-preparation/types` | [src/preparation.types.ts](src/preparation.types.ts) |

## Contract

- The package exports types only, including `PersonalToolRequest`, `PersonalPreparation` and
  `PersonalCredentialDispatch`. Runtime work belongs to the code that uses them.
- The contract limits the broker to the profile lock, the selected credential and its operator
  settings. Approver receives neither the profile lock nor private credentials.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/personal-preparation
```
