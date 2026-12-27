# Company release for saved routines

[Company release for saved routines](README.md)

## Public import

`@opencrane/tools-credentials-routine-release` exports:

- `routineCompanyAskFacts`, which checks the saved run behind a pending approval.
- `routineCompanyReleaseFacts`, which checks the run and account behind a release.

Only [credential release](../release/README.robot.md) may import this package.
The [dependency rules](../../../../.dependency-cruiser.cjs) enforce that.

## Contract

- Both functions read saved events and throw on a mismatch. They append nothing.
- They receive no credential and return no secret reference to a routine.
- They depend on Authz. Authz and Approver do not depend on them.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/routine-release
```
