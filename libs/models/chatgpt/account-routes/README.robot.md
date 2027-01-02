# Personal ChatGPT account requests

[Personal ChatGPT account requests](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-chatgpt-account-routes` | [src/route.ts](src/route.ts) |
| `@opencrane/models-chatgpt-account-routes/types` | [src/route.types.ts](src/route.types.ts) |

## Contract

- Status requests need one member check. Writes must also catch access removed during sign-in
  or storage.
- `PersonalPlanOptions` and `PersonalPlanService` describe the available operations. Account
  linking and plan confirmation must share one grant store so both refer to the same account.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/chatgpt/account-routes
```
