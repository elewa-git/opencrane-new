# Checking the saved run and approval

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Saved routines](../../README.md) › [Company approval](../README.md) › Source

Before a company tool call can proceed, check the owner's approval and the original run.
Tools supplies the saved events and uses the result to check the current account.

## Main files

- [approval.logic.ts](approval.logic.ts) matches the owner's decision and its single use
  to the exact tool, arguments, account and run.
- [run.logic.ts](run.logic.ts) replays the routine and returns the permissions accepted
  when the run started, if that run is still open and admitted.

[Tests and caller obligations](../README.robot.md)
