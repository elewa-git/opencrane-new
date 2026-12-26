# Tool approval fixtures

Check what a member can review, which requests need another sign-in and
how many times an agent can use an approved call.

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
