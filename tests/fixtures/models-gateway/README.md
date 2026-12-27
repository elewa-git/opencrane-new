# Models Gateway Test Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Models Gateway Test Fixtures

**Isolating local Gateway startup and delivery harnesses for automated test suites**

Test suites allocate temporary ports and request an exclusive database lock → **Starts the reviewed Gateway binary locally and prepares delivery test state** → Ops, server and integration suites exercise delivery against the isolated harness

Concurrent test runs can collide on shared database locks or probe another run's listening
ports. Requiring explicit bind confirmation and clean lock handoff prevents false readiness and
flaky test failures.

## Where it fits

Ops, server and integration suites plus sibling egress and runtime fixtures invoke these
helpers during setup. They receive a running local Gateway child process or an isolated
delivery harness.

### Business logic

- The pinned Gateway binary must report its own listener before startup returns, guarding
  against another run answering probes on the same ports.
- Lock acquisition waits until PostgreSQL clears the prior session's lock after termination.

[Gateway fixture helpers](test/README.md) · [Technical guide](README.robot.md)
