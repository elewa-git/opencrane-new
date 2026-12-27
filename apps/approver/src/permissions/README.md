# Read-only approvals

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Approver](../../README.md) › [Private permission listener](../README.md) › Read-only approvals

**Controlling which tools and websites assistants can reach**

Receive a catalogue or website request → **Check current permissions** → Return the answer

Permissions can change after a tool is registered or an administrator is appointed. These
checks look at the current records before a remote catalogue page is read or a change to the
allowed websites is approved. They only read those records.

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

Gateway uses the catalogue answer for each page, while only a test fixture currently
connects the website check to it.

Use the [website protocol](../../../../libs/protocol/computers/destinations/README.md)
to keep the answer tied to the same member and change.

The [private launcher](../../../../infra/dev-stack/private-gateway.ts) connects
the [catalogue checks](../../../../libs/tools/catalogue-approval/README.md) to Gateway.

### Business logic

```mermaid
flowchart TD
  decision{"Current role and grant confirmed?"} -->|Yes| yesPath["Website change may be approved"]
  decision -->|No| noPath["No approval is given"]
```

- Every catalogue page is checked against the current registration and policy.
- A website change must belong to this installation, and a missing role or grant refuses it.
- An outage leaves the answer unavailable, so no approval is given.

## How to run or test it

Run the [catalogue tests](../../../../libs/tools/catalogue-approval/README.md#how-to-run-or-test-it).


Run `nice -n 10 npx vitest run apps/admin-api/test/permission-setter.test.ts`.
