# Saved routines

[OpenCrane](../../README.md) › [Libraries](../README.md) › Saved routines

Read a past run → **Check what its owner approved** → Check the company account

A routine describes work an assistant can do on a schedule. Scheduling is switched off.
An installation can still have saved runs and approvals. A tool call must match the same
run and the exact action the owner reviewed.

## Where it fits

[Company approval](company-approval/README.md) checks the recorded run, definition and
approval for [Tools](../tools/credentials/routine-release/README.md). Tools reads the
history and checks whether the account and the tool are still available.

```mermaid
flowchart LR
  tools["Tools"] -->|saved events and proposed call| checks["Company approval"]
  checks -->|scopes, approval position and expiry| tools
  checks -.-> history["Authz routine replay"]
  checks -.-> records["Event definitions"]
```

### Business logic

An owner can stop a run after approving a call. The saved approval alone never allows
a credential release. The run must still be open and the caller must check live access.

## Where to read more

- [Routine events](../events/routines/README.md) define how records are saved and replayed.
- [Routine tables](../projections/routines/README.md) let people read the history.
- [Routines in OpenCrane](../../docs/architecture/areas.md#routines) describes the wider work.
