# Memory records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Memory event checks](../README.md) › Memory records

**Keeping a member's saved memories accurate over time**

A memory is saved, corrected, forgotten or maintained → **Check the record and the revision it concerns** → The event registry uses the checked definitions

People need a correction to replace the right fact. Checking the full identity helps prevent
one person's memory being mistaken for another's.

## Where it fits

The nightly Memory code in Ops uses these shared definitions for maintenance records.
Validation returns typed data that the code can use when preparing or reading a record.

### Business logic

```mermaid
flowchart TD
  decision{"Was it saved before versioning?"} -->|Yes| accepted["Read the earlier format"]
  decision -->|No| other["Check the revision details"]
```

- A correction must replace the prior revision and cannot depend on itself.
- A revision is identified by its silo, owner, scope and memory ID together.

[Record definitions](src/README.md) · [Nightly allowance checks](test/README.md) · [Technical guide](README.robot.md)
