# Tool approval fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Tool approval fixtures

**Approving an assistant's tool use**

An assistant requests a tool → **Review the saved request** → Use the approved call once

Some tools need a person's approval before an assistant can use them. These helpers set up
such a tool, send a request and let a test choose when the member decides. A failure in the
checks could mean that a forged request was accepted, a lost reply hid the decision or one
approval allowed a second call.

## What it is responsible for

Give each test a published tool that requires approval. Send the call
through the gateway, inspect the saved request as a signed-in member and
let the test decide when to submit a decision.

## Main files

- [Server and gateway](approval-fixture.ts) prepare the reviewed catalogue
  and the member session. The [fixture type](approval-fixture.types.ts) links
  both to one installation.
- [Command patch](approval-command.types.ts) describes the forged field sent in a refusal test.
- [Conversation history](approval-history.ts) saves earlier messages and
  advances the projection to the same position as the stream.
- [Browser checks](approval-browser.ts) open the same conversation on a phone
  and a desktop, interrupt a reply and verify that a second call is refused.

## How it connects

The approval tests use these helpers with the built Web app on phone and desktop screens,
then compare requests with the earlier conversation history.

The [approval suite](../../tools/approvals/decisions/approvals.test.ts) runs the built Web app against
the live Server routes. The [history checks](../../tools/approvals/approval-history.test.ts)
compare stored requests with the earlier conversation messages in NATS
and PostgreSQL.

## How to run or test it

Build Web first. Run the browser checks with Chromium and the test services available.

```sh
nice -n 10 npm run build --workspace apps/web
APPROVAL_BROWSER=1 nice -n 10 npm test -- apps/server/test/tools/approvals/decisions/approvals.test.ts
```
