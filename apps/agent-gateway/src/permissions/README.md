# Gateway website checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway connections](../README.md) › Gateway website checks

**Checking a proposed website access change**

Propose a website change → **Check the change privately** → Return the matching answer

An administrator may want to change the websites that assistants can visit. This check
carries one proposed change to Approver and brings back the answer. It is currently
connected only in the test installation.

## What it is responsible for

Only the [test installation](../../../../infra/dev-stack/test/website-permission.ts)
connects the website listener to Admin API and Approver.
Check the silo before forwarding a copy of the validated request. Reject a
mismatched answer or a cancelled check. Never forward the website list,
browser session or a caller-selected address. The signed command listener
and personal key service have no route for this check.

## Main files

[websites.ts](websites.ts) handles one cancellable request.
[website-listener.ts](website-listener.ts) requires different certificates
and issuing authorities to receive a request and to ask Approver for a check.

## How it connects

In that test installation, Admin API sends the proposed change and uses the answer tied to
the same member and change.

Use the [website protocol](../../../../libs/protocol/computers/destinations/README.md)
to keep the answer tied to the same member and change.

### Business logic

- The request must belong to the same installation before a checked copy is sent to
  Approver.
- A mismatched answer or cancelled check is rejected.
- The website list, browser session and any address chosen by the caller are never
  forwarded.

## How to run or test it

Run `nice -n 10 npx vitest run apps/admin-api/test/permission-setter.test.ts`.
