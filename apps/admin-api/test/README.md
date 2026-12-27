# Admin API socket tests

Check what happens when an admin retries a change on a different listener.

## What it is responsible for

Verify access, recovery and replay without starting Web Server. Check that
a saved demotion blocks both an old command and a fresh read.

## Main files

[permission-setter.test.ts](permission-setter.test.ts) opens two writable
listeners and one read-only listener for the same installation.
It also checks the matching [Gateway and Approver operations](../../../infra/dev-stack/test/website-permission.ts)
on website changes, including replay, demotion, reinstatement and timeout.
[Two private HTTPS connections](../../../libs/computers/website-permissions/README.md)
let these tests disconnect either peer and check that expiry stops both requests.
The tests verify the two Service names and certificates on the app listeners.
Approver uses the read-only projection connection. NATS must refuse a publish
to the website stream on that connection. Closing it must block a replay
while Admin API can still read the saved change.
[Transport tests](website-transport.test.ts) reject a foreign installation, an
unexpected role, another request's answer and requests to check personal keys.
They check the role before connecting and also send requests with untrusted
certificates to confirm the listener checks its callers independently.
The [mount tests](website-transport.test.ts) check the role and reject a
missing file, a link outside the volume, shared keys and excessive file permissions.
The disposable test issuer signs a second valid certificate for each role.
The connection must still reject the new leaf until the expected peer changes.
[process.ts](process.ts) starts a separate Node process and checks its exit status.
[settings.test.ts](settings.test.ts) rejects incomplete settings before startup.

## How it connects

The [permission setter](../src/permission-setter/README.md) uses test instances of
NATS, OpenFGA and PostgreSQL. The listener tests supply a member lookup. The separate
process reads the identity from PostgreSQL after replaying the member's join event.

## How to run or test it

Run `nice -n 10 npx vitest run apps/admin-api/test` at the repository root.
