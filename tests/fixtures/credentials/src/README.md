# Local account fixtures

Reproduce the provider and storage behaviour needed by the account tests.

## What it is responsible for

Use synthetic credentials and a temporary journal to reproduce failures
during sign-in, renewal, revocation and cleanup.

## Main files

- [Runtime](runtime.ts) starts NATS, PostgreSQL and OpenFGA for one suite.
- [Maintenance](maintenance/README.md) observes page counts and stops a scan before restart.
- [Storage](custody.ts) records private copies and checks deletion requests.
- [Consent](consent.ts) creates the account and can change access during a request.
- [Request reader](request.ts) rejects non-binary chunks before the service validates its body.
- [Provider](provider.ts) signs replies and records which tokens remain valid.

## How it connects

The [event store fixture](../../../../libs/event-store/main/test/testing.ts) sets a
short duplicate window only on a new, empty test broker.
The [account tests](../../../../libs/tools/accounts/test/renewal/README.md) and
[credential tests](../../../../libs/models/main/test/connection-custody.test.ts)
each register their own setup and cleanup hooks. They use the same local
[HTTPS fixture](../../../../libs/models/main/test/support/remote-mcp.ts).

## How to run or test it

Follow the [fixture instructions](../README.md#how-to-run-or-test-it).
