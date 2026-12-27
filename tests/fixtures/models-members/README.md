# Model Membership and Ownership Fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Model Membership and Ownership Fixtures

**Recording test membership events and injecting competing log writes for ownership migration tests**

Ownership suite opens a local event log → **Appends test members and competing writes** → Suite verifies projections and conflict handling

An ownership seed scans the authoritative event log before updating state, so a concurrent
write makes its expected position stale. Repeatable member setup and timed contention let
developers confirm migration code handles that race safely.

## Where it fits

Ownership integration suites call these helpers before and during scenario runs. They return
test member details and wait hooks used to verify rebuilt projections and stale-position
conflicts.

### Business logic

- Writing to the log after an ownership scan makes the seed's expected stream position out of
  date.

[Membership and migration helpers](test/README.md) · [Technical guide](README.robot.md)
