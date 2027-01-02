# Authorisation test fixtures

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Authorisation test fixtures

**Preparing realistic access checks in development and CI**

A test asks for a permission store, database or routine history → **The fixture prepares the requested test resources** → The test uses them to check its own access rules

Shared setup lets teams check access behaviour under the same conditions. Mixed bindings or
leftover containers could make one test affect another and hide a real access fault.

## Where it fits

Test suites for operations, administration, budgets and approvals import these helpers, as do
an upgrade recovery fixture and a Docker volume check. They receive prepared resources or
sample histories for use in their own checks.

### Business logic

```mermaid
flowchart TD
  decision{"Do all binding fields match?"} -->|Yes| accepted["Share the client"]
  decision -->|No| other["Use separate clients"]
```

- Clients are shared only when every OpenFGA binding field matches
- Clean-up targets the container the fixture created, even after a rename

[Fixture helpers and checks](test/README.md) · [Technical guide](README.robot.md)
