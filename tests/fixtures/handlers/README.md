# Handler test fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Handler test fixtures

**Preparing repeatable conditions for handler and recovery tests**

A test needs an event log and database → **These fixtures supply disposable services and controlled crash points** → The test exercises handlers and checks the outcome

Crash and timing faults are hard to reproduce by chance. Shared fixtures let developers stop
work at a known point and check that recovery neither loses nor repeats an effect.

## Where it fits

Upgrade recovery fixtures under `infra/package` import the shared helpers. Tests receive
disposable event logs, databases and timing controls for their scenarios.

### Business logic

- Fixtures exercise the real job handlers while keeping ordinary test output quiet.
- Session diagnostics leave out query text and application names because either may contain
  secrets.

[Shared handler test support](test/README.md) · [Technical guide](README.robot.md)
