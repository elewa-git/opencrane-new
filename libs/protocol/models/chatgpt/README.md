# ChatGPT account protocol

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Model and spending contracts](../README.md) › ChatGPT account protocol

Link a ChatGPT plan → **Check the account messages** → Show status and usage

A member who links a ChatGPT plan needs to see whether the link works and how much of the plan is used. Old usage figures or an unexpected sign-in address could mislead them. This package gives Server and Web one shared set of checks for those messages.

## What this is

This is a small TypeScript library of Zod schemas, types and one usage function. It describes ChatGPT plan account status, link commands, sign-in redirects, usage windows and expiry.

## Where it fits

Server and Web import the same definitions, so both agree on what a valid account result contains. A caller gets a checked value it can use, or a validation error.

```mermaid
flowchart LR
  Web[Web]
  Server[Server]
  Package["@opencrane/protocol-models-chatgpt"]
  Zod[zod]
  ConversationIds["@opencrane/events-conversations/ids"]
  Web -.->|imports| Package
  Server -.->|imports| Package
  Package -.->|imports| Zod
  Package -.->|imports| ConversationIds
  Server -->|account status and usage| Web
```

### Business logic

- Usage is current for less than 300 seconds after it was checked.
- Each usage window expires at its own reset time.
- One expired manual reset removes the whole manual reset count, because the list of dates may be incomplete.
- A missing manual reset count means the count is unknown. A count of zero is a known value.

```mermaid
flowchart TD
  Start[Usage and current time] --> Valid{Usage present and time finite?}
  Valid -->|no| None[Return undefined]
  Valid -->|yes| Age{Age from 0 to under 300 seconds?}
  Age -->|no| None
  Age -->|yes| Windows[Keep windows that reset in the future]
  Windows --> Resets{Manual resets present with no expired date?}
  Resets -->|yes| Keep[Keep the reset count]
  Resets -->|no| Drop[Leave the reset count out]
  Keep --> Result[Return current usage]
  Drop --> Left{Any windows left?}
  Left -->|yes| Result
  Left -->|no| None
```

## What it is responsible for

- The four account commands, which are `status`, `start`, `disconnect` and `callback`
- The account results that callers can receive
- The approved OpenAI address for a sign-in redirect
- The shape and age limit of usage figures

Callers handle provider requests, sessions, storage and permissions.

## Processes it handles

1. **Check a command.** `chatGptCommandSchema` checks the fields for the chosen action.
2. **Check a result.** `chatGptResultSchema` accepts a connected account, another account status or an approved redirect.
3. **Prepare usage for display.** `currentChatGptUsage` removes figures that are out of date.

```ts
import { chatGptUsageSchema, currentChatGptUsage } from '@opencrane/protocol-models-chatgpt'

const nowSeconds = Math.floor(Date.now() / 1000)
const usage = chatGptUsageSchema.parse({
  checkedAt: nowSeconds,
  windows: [{ usedPercent: 40, windowDurationMins: 300, resetsAt: nowSeconds + 3600 }],
})
const current = currentChatGptUsage(usage, nowSeconds)
```

## How to run or test it

This library has no process to start. Check its types from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-chatgpt
```

The [test guide](test/README.md) describes the usage behaviour covered by tests.

## Where to read more

[plan.ts](src/plan.ts) exports `chatGptPlanRefusalSchema` and `chatGptPlanOfferIdSchema` at `@opencrane/protocol-models-chatgpt/plan`. [plan.types.ts](src/plan.types.ts) exports `ChatGptPlanRefusal` at `@opencrane/protocol-models-chatgpt/plan/types`. Sign-in and usage contracts stay at the package root.

- [Technical guide](README.robot.md) for exact fields and limits
- [Source guide](src/README.md) for the layout of the code
