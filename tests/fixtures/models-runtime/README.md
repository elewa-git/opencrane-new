# Models Runtime Test Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Models Runtime Test Fixtures

**Building isolated Models library histories, provider harnesses and seeded allowances for runtime test suites**

Suites select a runtime, managed provider, catalogue or native allowance helper → **Builds isolated Models histories, local dependencies and seeded allowance records** → App and library tests verify decisions, approvals, settlements, retries and access rules

Runtime tests span event history, budget settlement, provider changes and tool approvals, where
race conditions or lingering background delivery can corrupt assertions. Isolated fixture
harnesses keep histories separate and settlement checks reliable across original and replayed
actors.

## Where it fits

Agent gateway, computer, server, Models library and integration suites call these helpers
before running scenarios. They return isolated history builders, settlement waiters, managed
provider harnesses, catalogue evidence or seeded native allowances.

### Business logic

- Settlement checks count a confirmed zero charge as settled for both original and replayed
  budget actors.
- Managed provider fixtures stop background delivery before inserting deliberately foreign
  history.

[Runtime fixture helpers](test/README.md) · [Technical guide](README.robot.md)
