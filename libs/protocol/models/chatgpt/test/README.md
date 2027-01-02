# ChatGPT usage tests

[OpenCrane](../../../../../README.md) › [Shared libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [ChatGPT account protocol](../README.md) › ChatGPT usage tests

These tests protect the figures a member sees after linking a ChatGPT plan.

## Main file

[chatgpt-usage.test.ts](chatgpt-usage.test.ts) covers four areas.

- Two usage windows and a separate reset count, with partial expiry details, appear only for a linked account.
- An unknown reset count stays distinct from a verified zero, even without a usage window.
- Expired windows are removed independently, with no guess about how much a reset restored.
- Invalid percentages, counts, durations, timestamp units and unfiltered provider data are refused.

## Boundaries

The test names focus on usage. They do not name separate cases for link commands or redirect addresses.

## Verification

Check the package types with this command.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-models-chatgpt
```

A type check does not show that these behaviour tests pass.

## Related files

- [Protocol source](../src/chatgpt.ts)
- [Package overview](../README.md)
