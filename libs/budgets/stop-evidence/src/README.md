# Stop evidence source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Budgets](../../README.md) › [Evidence for stopping spending](../README.md) › Stop evidence source

Start with the root stop reader for the general checks, then use the approval reader for
routines that ended on an approval outcome.

## Main files

- [root-stop-evidence.ts](root-stop-evidence.ts) — Checks saved stop reasons and identifies the
  affected run
- [routine-approval-evidence.ts](routine-approval-evidence.ts) — Reads the saved final outcome
  of a routine approval
- [stop-reason-rules.ts](stop-reason-rules.ts) — Checks that an event supports the reason given
- [routine-run-rules.ts](routine-run-rules.ts) — Decides which routine run a pause or loss of
  access applies to
- [approval-evidence-rules.ts](approval-evidence-rules.ts) — Checks each approval record against
  the run and its owner
- [models](models/README.md) — Describes the run, the reason and the saved proof

[Verification](../README.robot.md#verification)
