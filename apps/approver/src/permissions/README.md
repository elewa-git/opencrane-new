# Read-only approvals

Check a remote catalogue page or a proposed change to the websites that assistants may visit.

## What it is responsible for

[Catalogue approval](catalogue.ts) checks the current registration and policy
for every page. Gateway supplies neither an address nor a credential.

[Website approval](websites.ts) accepts a request for the
installation's silo only. Read membership and ownership from the event store
and check the live admin relation and applied membership facts. Return both
positions on approval. A missing role or grant refuses access. Leave an outage
unavailable. Only the [test fixture](../../../../infra/dev-stack/test/website-permission.ts)
connects the operation to Gateway. The personal key listener accepts no website requests.

## Main files

[catalogue.ts](catalogue.ts) binds reads to the installed silo.
[websites.ts](websites.ts) handles one cancellable website request.
[website-listener.ts](website-listener.ts) accepts only the expected
Gateway certificate, on a port separate from the personal key service.

## How it connects

Use the [website protocol](../../../../libs/protocol/computers/destinations/README.md)
to keep the answer tied to the same member and change.

The [private launcher](../../../../infra/dev-stack/private-gateway.ts) connects
the [catalogue checks](../../../../libs/tools/catalogue-approval/README.md) to Gateway.

## How to run or test it

Run the [catalogue tests](../../../../libs/tools/catalogue-approval/README.md#how-to-run-or-test-it).


Run `nice -n 10 npx vitest run apps/admin-api/test/permission-setter.test.ts`.
