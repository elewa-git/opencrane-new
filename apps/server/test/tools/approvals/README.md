# Tool approvals

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Tool requests](../README.md) › Tool approvals

**Approving an assistant's tool request**

Assistant asks to use a tool → **Member finds the request** → Member approves or refuses

An approval request can sit in a conversation while new messages keep arriving. These tests
check that each request stays tied to the right turn, appears only to members who may see it
and can be listed within a set reading limit. A failure could link an approval to the wrong
turn or show it to the wrong person.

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

Approval fixtures connect a known chat to a test tool and the browser, giving the tests a
complete request to follow.

[Approval fixtures](../../support/approvals/README.md) connect a known chat to a test tool
and the browser.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/approvals
```
