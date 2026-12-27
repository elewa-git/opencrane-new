# ChatGPT protocol technical guide

## Package contract

| Item | Value |
| --- | --- |
| Package | `@opencrane/protocol-models-chatgpt` |
| Public exports | `.` from [src/chatgpt.ts](src/chatgpt.ts), `./plan` from [src/plan.ts](src/plan.ts) and `./plan/types` from [src/plan.types.ts](src/plan.types.ts) |
| Callers | Server and Web |
| Source imports | `zod` and `@opencrane/events-conversations/ids` |

## Exports

| Export | Kind | Names |
| --- | --- | --- |
| `@opencrane/protocol-models-chatgpt` | Schemas | `chatGptCommandSchema`, `chatGptUsageSchema`, `chatGptAccountSchema`, `chatGptResultSchema` |
| `@opencrane/protocol-models-chatgpt` | Types | `ChatGptCommand`, `ChatGptUsage`, `ChatGptResult` |
| `@opencrane/protocol-models-chatgpt` | Constant | `CHATGPT_USAGE_MAX_AGE_SECONDS`, equal to `300` |
| `@opencrane/protocol-models-chatgpt` | Function | `currentChatGptUsage(usage, nowSeconds)` |
| `@opencrane/protocol-models-chatgpt/plan` | Schemas | `chatGptPlanRefusalSchema`, `chatGptPlanOfferIdSchema` |
| `@opencrane/protocol-models-chatgpt/plan/types` | Type | `ChatGptPlanRefusal` |

All object schemas are strict and reject unknown fields.

## Commands

Every command requires these fields.

- `sessionDigest` is exactly 64 lowercase hexadecimal characters.
- `origin` is a URL of at most 512 characters.

| `action` | Additional fields |
| --- | --- |
| `status` | None |
| `start` | Required `returnTo`, either `account` or `spending` |
| `disconnect` | None |
| `callback` | Required `state` of 1 to 512 characters, optional `code` of 1 to 4096 characters, optional boolean `denied` |

The callback schema accepts `code` and `denied` together, and also accepts neither. The caller must decide how to handle those combinations.

## Usage

| Field | Contract |
| --- | --- |
| `checkedAt` | Unix seconds |
| `windows` | Required array of at most two windows |
| `windows[].usedPercent` | Number from 0 to 100 |
| `windows[].windowDurationMins` | Positive integer |
| `windows[].resetsAt` | Unix seconds |
| `manualResets` | Optional |
| `manualResets.availableCount` | Non-negative integer |
| `manualResets.expiresAt` | Unix seconds array with no more entries than `availableCount` |

Timestamps are positive integers up to `253402300799`. This limit excludes present-day millisecond timestamps.

## Current usage

`currentChatGptUsage` applies these rules.

1. Return `undefined` when usage is missing or `nowSeconds` is not finite.
2. Return `undefined` when `checkedAt` is in the future or its age is at least 300 seconds.
3. Keep windows where `resetsAt > nowSeconds`.
4. Drop all of `manualResets` when any listed expiry is at or before `nowSeconds`.
5. Return `undefined` when neither windows nor manual resets remain.

A known count of zero is retained when the usage is current. The function does not change its input or validate it against the schema.

## Results

| `status` | Fields |
| --- | --- |
| `connected` | Optional `email`, `returnTo` and `usage` |
| `unavailable`, `ready`, `cancelled`, `failed`, `needs_consent`, `expired` | Optional `email` and `returnTo` |
| `redirect` | Required `url` |

`email` must be a valid address of at most 320 characters. `returnTo` uses the same values as the `start` command.

A redirect URL has a maximum length of 8192 characters and must meet all these conditions.

- The origin is `https://auth.openai.com`.
- The path is `/api/accounts/authorize`.
- There is no username, password or fragment.

## Plan refusals

`@opencrane/protocol-models-chatgpt/plan` from [src/plan.ts](src/plan.ts) exports `chatGptPlanRefusalSchema` and `chatGptPlanOfferIdSchema`, and imports `@opencrane/events-conversations/ids`. `chatGptPlanOfferIdSchema` requires exactly 64 lower-case hexadecimal characters.

The named `ChatGptPlanRefusal` type lives alone at `@opencrane/protocol-models-chatgpt/plan/types` from [src/plan.types.ts](src/plan.types.ts). Sign-in and usage contracts remain at the package root `@opencrane/protocol-models-chatgpt`.

## Limitations

- Redirect query parameters are not checked.
- `origin` is checked as a URL. The schema does not compare it with an allowed origin.
- The package does not authenticate sessions, contact OpenAI or store accounts.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-chatgpt
```

This command checks types. Usage behaviour is covered by [test/chatgpt-usage.test.ts](test/chatgpt-usage.test.ts).

## Related guides

- [Package overview](README.md)
- [Source guide](src/README.md)
- [Test guide](test/README.md)
