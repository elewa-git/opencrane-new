# Personal chat setup

[Personal chat setup](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-sessions-personal` | [src/personal-chat.ts](src/personal-chat.ts) |
| `@opencrane/conversations-sessions-personal/types` | [src/personal-chat.types.ts](src/personal-chat.types.ts) |
| `@opencrane/conversations-sessions-personal/access` | [src/plan-access.ts](src/plan-access.ts) |

## Contract

- `canChoosePersonalPlan` checks the saved assistant's current model access before the member's
  choice is confirmed.
- The server supplies the model policy and the service that checks an offered plan. Permissions
  used to confirm a plan must come from the same silo.
- The welcome step checks model readiness without looking up the member's plan.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/sessions/personal
```
