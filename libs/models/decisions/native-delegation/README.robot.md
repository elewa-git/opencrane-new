# Delegated turn checks

[Delegated turn checks](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-decisions-native-delegation/descendant` | [src/descendant-admission.ts](src/descendant-admission.ts) |
| `@opencrane/models-decisions-native-delegation` | [src/native-call-check.ts](src/native-call-check.ts) |
| `@opencrane/models-decisions-native-delegation/types` | [src/native-call.types.ts](src/native-call.types.ts) |

## Contract

- `checkNativeCall` checks saved identity, root activity and current access before refusing.
  The public refusal does not reveal which claims were checked.
- `reserveNativeCall` recovers the permit and decision for one internal call, then admits its
  send once.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/decisions/native-delegation
```
