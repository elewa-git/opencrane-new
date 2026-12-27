# Gateway website listener tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Agent Gateway](../../README.md) › [Private gateway tests](../README.md) › Gateway website listener tests

**Checking website permission settings**

Supply gateway settings → **Try to start the listener** → Confirm refusal or clean shutdown

The private website check should open only when its settings belong together. These tests
supply mixed installations, reused identities and unsafe addresses, then watch for attempts
to open a connection. A failure could mean that the listener is exposed too widely or cannot
stop while a caller is still connecting.

## What it is responsible for

Reject mixed installations, reused identities, invalid ports, hostnames
and addresses that would listen on every interface. Stop a listener
while a test caller still has an unfinished TLS connection.

## Main files

[website-listener.test.ts](website-listener.test.ts) records DNS lookups
and listen calls while starting the [Gateway listener](../../src/permissions/website-listener.ts).

## How it connects

Maintainers use these startup and shutdown results alongside the Admin API tests, which
cover successful requests.

Use [disposable certificates](../../../../infra/dev-stack/key-check-certificates.ts).
The [Admin API tests](../../../admin-api/test/README.md) cover successful requests.

## How to run or test it

Run `nice -n 10 npx vitest run apps/agent-gateway/test/permissions` from the repository root.
