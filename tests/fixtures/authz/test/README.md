# Fixture helpers and checks

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Authorisation test fixtures](../README.md) › Fixture helpers and checks

These files address the risk of tests sharing the wrong permission client or leaving containers
behind after an interruption.

## Main files

- [permission-store.test.ts](permission-store.test.ts) — Check creation of a permission store
  and authorisation handler for one silo
- [routine-fixture.ts](routine-fixture.ts) — Build sample routine, membership and event
  histories
- [services.test.ts](services.test.ts) — Check client sharing, connection reuse and container
  removal
- [services.ts](services.ts) — Prepare permission stores, OpenFGA and databases for test
  callers

[Verification](../README.robot.md#verification)
