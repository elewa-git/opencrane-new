# Private model service startup

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Model configuration](../README.md) › Private model service startup

**Starting paid model calls**

Launch the private service → **Load the saved configuration** → Accept or stop paid calls

Paid model calls depend on a private service that can account for provider usage. These
tests check how the development stack starts that service, moves to managed credentials
after the recorded change and recovers from a restart. A failure could mean that calls
continue when usage cannot be counted, or that an outdated route returns.

## What it is responsible for

Verify that gateway traffic uses managed credentials only after the recorded change. Stop
the process when it can no longer account for provider usage. Check that a restart loads
the latest saved configuration and ignores outdated routes.

## Main files

- [Service recovery](models-main.test.ts) exercises startup, budget upgrades, usage ingestion
  and recovery from a delayed NATS reply.
- [The lease check](poll-lease.ts) fails one database query with a broker timeout
  after the month check. The process must exit before expiring any reservations.
  A request for Approver’s public keys checks only whether the listener is
  still reachable during Gateway shutdown. The test never asks for
  permission or a change to spending.
- [Final reports](final-usage.ts) adds a report as Agent Gateway stops. The tests can pause
  a routine's lease check until the stop signal arrives, then complete or fail the query.
  They also check what happens if the writer loses its connection after the gateway stops.
- [Key location](model-key-location.test.ts) checks how the launcher selects the default
  path, an explicit path and managed credentials without reading a key. It checks
  which installations require a dedicated directory for personal grants.
- [Provider credentials](models-managed.test.ts) tests the switch from a static key to
  managed calls and checks that diagnostics keep credentials private.

## How it connects

The private service launcher starts each test process, a local provider records its requests
and the tests compare those requests with saved events and service readiness.

The [private service launcher](../../../../../infra/dev-stack/private-services.ts) starts
each test process with separate loopback ports for Gateway commands, Approver,
Budget, dispatch and Memory preparation. The [managed provider fixture](../../../../../tests/fixtures/models-runtime/test/managed-fixture.ts)
supplies local credentials and records requests. The tests read the resulting events from
NATS and check service readiness through HTTP.

## How to run or test it

Use the [Server test services](../../README.md) with the local Agent Gateway binary
available. Run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/models/startup
```
