# Website approvals

Check one proposed change to the websites that assistants may visit.

## What it is responsible for

[Website approval](websites.ts) accepts a request for the
installation's silo only. Read membership and ownership from the event store
and check the live admin relation and applied membership facts. Return both
positions on approval. A missing role or grant refuses access. Leave an outage
unavailable. Only the [test fixture](../../../../infra/dev-stack/test/website-permission.ts)
connects the operation to Gateway. The personal key listener accepts no website requests.

## Main files

[websites.ts](websites.ts) handles one cancellable request.

## How it connects

Use the [website protocol](../../../../libs/protocol/computers/destinations/README.md)
to keep the answer tied to the same member and change.

## How to run or test it

Run `nice -n 10 npx vitest run apps/admin-api/test/permission-setter.test.ts`.
