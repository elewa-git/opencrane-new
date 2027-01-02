# Model Account Connection Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Model Account Connection Fixtures

**Preparing reviewed tool endpoints, assistant access evidence, consent wait lists and saved OAuth choices for connection tests**

Connection suite starts a local event store → **Seeds reviewed endpoints, grants and OAuth choices** → Suite checks selection and consent behaviour

Account selection and custody checks depend on accurate event history and timed revocations.
Faulty setup can hide bugs that let revoked access or stale consent proceed.

## Where it fits

Models library suites and server connection or routine tests call these helpers during setup.
They return seeded event records, release digests, wait schedules and OAuth state for
assertions.

### Business logic

- A member's direct grant stays separate from team access to the same tool.
- Access must remain valid after each waiting step before private consent is released.

[Account connection setup helpers](test/README.md) · [Technical guide](README.robot.md)
