# Gateway website listener tests

Check the Gateway settings before it opens a private website port.

## What it is responsible for

Reject mixed installations, reused identities, invalid ports, hostnames
and addresses that would listen on every interface. Stop a listener
while a test caller still has an unfinished TLS connection.

## Main files

[website-listener.test.ts](website-listener.test.ts) records DNS lookups
and listen calls while starting the [Gateway listener](../../src/permissions/website-listener.ts).

## How it connects

Use [disposable certificates](../../../../infra/dev-stack/key-check-certificates.ts).
The [Admin API tests](../../../admin-api/test/README.md) cover successful requests.

## How to run or test it

Run `nice -n 10 npx vitest run apps/agent-gateway/test/permissions` from the repository root.
