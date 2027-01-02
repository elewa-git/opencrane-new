# Ownership changes

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [People and access](../README.md) › Ownership changes

**Appointing owners and handing over responsibility for an installation**

An owner or admin requests an ownership change → **The library checks their role and prepares or confirms the saved change** → Server routes report progress and use the confirmed owner list

An installation needs a clear record of who is responsible for it. Waiting for confirmation
keeps a pending appointee out of the active owner list.

## Where it fits

The server's ownership routes use this library to check requests and return a receipt showing
progress. The operations worker registers the handler that confirms saved appointments.

The welcome process reads [summaries](src/admission-summary.logic.ts) of how a person
joined and who owns the installation. It can then read only the changes since its last
check. Both the summaries and a full history use the [same rules](src/member-role.logic.ts)
to decide whether that person is an owner.

### Business logic

```mermaid
flowchart TD
  decision{"Appointment confirmed?"} -->|Yes| accepted["Appointee joins active owners"]
  decision -->|No| other["Transfer stays pending"]
```

- An appointment is confirmed only while the appointed member remains active
- Either party can check progress after an owner steps down

[Ownership source](src/README.md) · [Technical guide](README.robot.md)
