# Rebuild orchestration

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Projection table rebuilds](../README.md) › Rebuild orchestration

Each rebuild has its own file, so you can follow it from saved history to the final replacement.

## Main files

- [member-rebuild.procedure.ts](member-rebuild.procedure.ts) — Rebuilds the member list
- [tool-register-rebuild.procedure.ts](tool-register-rebuild.procedure.ts) — Rebuilds the tool register
- [computer-rebuild.procedure.ts](computer-rebuild.procedure.ts) — Rebuilds the list of Computers
- [models](models/README.md) — Describes the options for a rebuild
- [table-rows.infra.ts](table-rows.infra.ts) — Reads whole tables so that a rebuild can compare them

[Verification](../README.robot.md#verification)
