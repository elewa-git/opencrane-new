# Company release for saved routines

[Company release for saved routines](README.md)

## Public import

`@opencrane/tools-credentials-routine-release` exports:

- `routineCompanyAskFacts`, which checks the owner’s approval and the recorded use of the permit.
- `routineCompanyReleaseFacts`, which checks the run and account behind a release.

Only [credential release](../release/README.robot.md) may import this package.
The [dependency rules](../../../../.dependency-cruiser.cjs) enforce that.

## Contract

- Both functions read saved events and throw on a mismatch. They append nothing.
- They receive no credential and return no secret reference to a routine.
- [Routines](../../../routines/company-approval/README.robot.md) checks the complete approval
  and routine streams. The reader checks the returned expiry against the current time and
  passes the approval position to the caller for the final access check.
- Check the selection, account, profile, tool, destination and scopes against the release.
  Keep the run's original scopes as an additional limit on what the tool may request.
- Read the routine, selected profile and tool records within the ten-second history window.
  Recheck the routine position separately before use. Do not put the routine stream in the
  short access check.
- Approver cannot load these checks or start a tool call.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/routine-release
```
