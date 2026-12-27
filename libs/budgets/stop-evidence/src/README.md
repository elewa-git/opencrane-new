# Stop evidence source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Evidence for stopping spending](../README.md) › Stop evidence source

Start with the root stop reader for the general checks, then use the approval reader for
routines that ended on an approval outcome.

## Main files

- [root-stop-evidence.ts](root-stop-evidence.ts) — Checks saved stop reasons and identifies the
  affected run
- [routine-approval-evidence.ts](routine-approval-evidence.ts) — Reads the saved final outcome
  of a routine approval

[Verification](../README.robot.md#verification)
