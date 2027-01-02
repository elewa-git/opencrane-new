# ChatGPT protocol source

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [ChatGPT account protocol](../README.md) › ChatGPT protocol source

This folder holds the definitions that Server and Web share when they handle a linked ChatGPT plan.

## Main files

[plan.ts](plan.ts) defines `chatGptPlanRefusalSchema` and `chatGptPlanOfferIdSchema` for `@opencrane/protocol-models-chatgpt/plan`, with 64-character lower-case hexadecimal offer identifiers and imports from `@opencrane/events-conversations/ids`.

[plan.types.ts](plan.types.ts) holds the standalone `ChatGptPlanRefusal` type for `@opencrane/protocol-models-chatgpt/plan/types`.

[chatgpt.ts](chatgpt.ts) is the package's main public entry point. It contains three groups of definitions.

- **Commands** ask for status, start a link, disconnect an account or handle the sign-in callback.
- **Usage** describes plan windows and manual resets, then removes figures that have expired.
- **Results** describe the account state or an approved sign-in redirect.

## Boundaries

The code checks values passed to it. The current time is also passed in by the caller. Network requests, saved accounts and permission checks belong to the callers.

All timestamps here are Unix seconds. Convert them before passing them to a JavaScript `Date`, which uses milliseconds.

## Verification

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-chatgpt
```

Usage behaviour is covered by [chatgpt-usage.test.ts](../test/chatgpt-usage.test.ts).

## Related guides

- [Package overview](../README.md)
- [Technical guide](../README.robot.md)
