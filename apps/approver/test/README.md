# Approver socket tests

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Approver](../README.md) › Approver socket tests

**Checking that private tool access is safe**

Start a real local listener → **Change access or break connections** → Confirm unsafe requests are refused

A member might lose access while their request is still being checked, or the service might
restart halfway through. These tests recreate such moments with a real local listener and a
free, read-only tool. A failure could mean that an old approval still works, a private key
reaches a permission check or a lost service grants access.

## What it is responsible for

Check that the shared service listens on loopback and releases unfinished requests.
Start a separate personal approval process with only its own credentials.
Keep candidate keys and caller instructions out of permission checks.

## Main files

[decision-listener.test.ts](decision-listener.test.ts) starts a request for a web pass.
It stops the listener before the destination arrives, checks that no pass was
signed and closes the listener a second time.
[Personal key checks](personal-key.test.ts) pin the reference type and reject
unrecognised fields before reading the event log. A missing member must receive
a membership refusal even when the grant read also failed.
[The saved history](personal-key-history.ts) publishes a free, read-only tool
and changes member and team grants during address lookup. Check that a restored
grant or publication requires a new request and that unrelated changes are safe.
[Exchange tests](approval-exchange.test.ts) verify the private TLS roles, a
single successful delivery to a local MCP, lost connections, altered reviews,
timeouts, challenges replayed on another replica and a replaced grant during DNS.
[Two Service names](../../../infra/dev-stack/test/service-name.ts) resolve to the same local listener. Only the installation named
in the certificate can complete a check.
The packaged launcher must refuse missing role files or a stopped listener in
both model modes. The owner and Compose stacks still check locally.

[Process tests](personal-main.test.ts) start the real listener in a child process,
check a reference and replace the process with a fresh one on the same port.
The packaged Gateway client must then confirm a new review with that process.
They verify that pending checks do not survive replacement, the event log stays
unchanged and a lost permission service cannot grant access.

## How it connects

Maintainers use the results to spot unsafe changes to the approval service, without needing
a running gateway, PostgreSQL or a paid provider.

The test runs the [application entry point](../src/main.ts) with an in-memory
[model history](../../../tests/fixtures/models-requests/test/model-admission.ts).
The independent process tests use temporary [NATS credentials](../../../libs/event-store/main/README.md)
and an isolated OpenFGA container. Neither test path needs PostgreSQL or a provider.

## How to run or test it

Run `nice -n 10 npx vitest run apps/approver/test` from the repository root.
