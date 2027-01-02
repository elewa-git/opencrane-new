# Routine records

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Routine records


**Keeping saved routines readable while the feature is parked**

A routine was saved earlier → **Read its records and rebuild its state** → Reviews and replay use the result

A routine asks a shared agent to do the same work on a schedule. New scheduling is switched
off, but installations may still hold saved routines. These packages keep those records
readable so that a rebuild, a member's removal or a provider review reaches the right answer.

## Where it fits

```mermaid
flowchart LR
  records["Records<br/>names and field checks"]
  registry["Event registry"] -.-> records
  schedule["Schedule<br/>calendar dates"] -.-> records
  state["State<br/>rebuilt routine"] -.-> records
  state -.-> registry
  readers["Authz, Budgets, Projections<br/>Ops and Server"] -.-> state
```

The arrows show source imports. The registry needs the records, and rebuilding a routine needs
the registry's parser. Keeping the two in separate packages avoids a circular import.

## Packages

- [Routine record definitions](records/README.md) name each saved change and check its fields.
- [Routine dates](schedule/README.md) work out when a schedule falls due.
- [Rebuilt routine state](state/README.md) replays the saved changes to one routine.

None of these packages starts a routine, grants access or spends money. The
[routine tables](../../projections/routines/README.md) use the rebuilt state, and the
[registry checks](../../../tests/events/routines/README.md) exercise the definitions and parser together.
