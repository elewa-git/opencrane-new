# Tool approvals

Follow an approval while the conversation around it keeps growing.

## What it is responsible for

Check which requests a member can see, what binds each approval to a turn and how much
history the list may read.

## Main files

- [Decision tests](decisions/README.md) check permission, retry and cancellation after a restart.
- [approval-history-fixture.test.ts](approval-history-fixture.test.ts)
- [approval-history.test.ts](approval-history.test.ts)
- [approval-listing-reads.test.ts](approval-listing-reads.test.ts)
- [approval-start-integrity.test.ts](approval-start-integrity.test.ts)
- [approval-tool-choices.test.ts](approval-tool-choices.test.ts)

## How it connects

[Approval fixtures](../../support/approvals/README.md) connect a known chat to a test tool
and the browser.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/approvals
```
