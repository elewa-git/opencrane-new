# Gateway website checks

Check one proposed change to the websites that assistants may visit.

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

Use the [website protocol](../../../../libs/protocol/computers/destinations/README.md)
to keep the answer tied to the same member and change.

## How to run or test it

Run `nice -n 10 npx vitest run apps/admin-api/test/permission-setter.test.ts`.
