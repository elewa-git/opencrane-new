# Turn Admission

[Turn Admission](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-admission/schema` | [src/admission.schema.ts](src/admission.schema.ts) |
| `@opencrane/conversations-admission` | [src/admission.ts](src/admission.ts) |
| `@opencrane/conversations-admission/types` | [src/admission.types.ts](src/admission.types.ts) |
| `@opencrane/conversations-admission/children` | [src/child-turn.ts](src/child-turn.ts) |
| `@opencrane/conversations-admission/children/types` | [src/child-turn.types.ts](src/child-turn.types.ts) |

## Contract

- A repeated turn reads its original allowance before current access is checked.
- Access is rechecked on both sides of the spending check within the original deadline.
- A message can opt out of Memory, but admission selects the actual `ExecutionMode`.
- `admitChildTurn` matches the saved start to the requester, thread and Computer before
  assigning a payer. The inventory records no runtime caller for it.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/admission/main
```
