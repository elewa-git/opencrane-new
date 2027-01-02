# Deciding a tool request

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Tool requests](../../README.md) › [Tool approvals](../README.md) › Deciding a tool request

**Deciding on one exact tool call**

Read the pending request → **Approve or refuse the call** → Check whether a retry is safe

Approving a tool request gives permission for one exact call. These tests check what happens
when a member decides in two tabs, loses a reply or tries again after an interruption. A
failure could let an approval be reused, repeat a call the tool had already received or
expose request details in status replies and audit logs.

## What it is responsible for

Exercise the Server routes for reading, approving and refusing a request. Check that a
member can try again only when the gateway proves the tool never received the original
call. Keep request arguments out of status replies and the audit log.

## Main files

- [Approval decisions](approvals.test.ts) cover access, sign-in and one use
  across two tabs. Chromium also checks the approval card and a lost reply.
- [Retry checks](approval-retry.test.ts) compare the original attempt with the call
  still waiting on the Computer. They check the saved evidence before allowing a retry.
- [Cancellation history](approval-cancellation.test.ts) checks UTC times, expiry and
  cancellation reasons after restart and replay.
- [Examples](examples.ts) describe the expected decisions, cancellation reasons and
  tool replies independently of Server.

## How it connects

Test services run Server and the gateway with a tool that needs approval, then the approval
reader checks the events saved after each decision.

The [test services](../../../support/approvals/README.md) start Server and the gateway
with a tool that needs approval. The [approval reader](../../../../../../libs/tools/approvals/README.md)
checks the saved events. The [route](../../../../src/chat/approvals/README.md) checks
the signed-in member before returning the result.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.
For the browser case, build Web and set `APPROVAL_BROWSER=1` before running the decision tests.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/approvals/decisions
```
