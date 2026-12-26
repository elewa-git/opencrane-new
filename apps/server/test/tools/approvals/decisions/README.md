# Deciding a tool request

Check that a member’s permission applies to one exact call and ends when the request changes.

## What it is responsible for

Exercise the Server routes for reading, approving and refusing a request. Check that a
member can try again only when the gateway proves the tool never received the original
call. Keep request arguments out of status replies and the audit log.

## Main files

- [Approval decisions](../../../approvals.test.ts) cover access, sign-in and one use
  across two tabs. Chromium also checks the approval card and a lost reply.
- [Retry checks](approval-retry.test.ts) compare the original attempt with the call
  still waiting on the Computer. They check the saved evidence before allowing a retry.
- [Cancellation history](approval-cancellation.test.ts) checks UTC times, expiry and
  cancellation reasons after restart and replay.
- [Examples](examples.ts) describe the expected decisions, cancellation reasons and
  tool replies independently of Server.

## How it connects

The [test services](../../../support/approvals/README.md) start Server and the gateway
with a tool that needs approval. The [approval reader](../../../../../../libs/tools/approvals/README.md)
checks the saved events. The [route](../../../../src/chat/approvals/README.md) checks
the signed-in member before returning the result.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.
For the browser case, build Web and set `APPROVAL_BROWSER=1` before running the decision tests.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/approvals.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/approvals/decisions
```
