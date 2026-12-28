# Saved routine release checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Company release for saved routines](../README.md) › Saved routine release checks

The release reader asks [Routines](../../../../routines/company-approval/README.md) for
the owner's approval and the permissions saved for the run. It then checks the account
against the current profile and tool policy.

## Main files

- [routine-company-release.ts](routine-company-release.ts) reads the histories and returns
  the account evidence, expiry and checks needed before a credential release.

[Technical guide](../README.robot.md)
