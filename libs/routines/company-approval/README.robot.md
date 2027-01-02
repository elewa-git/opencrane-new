# Company approval for a saved run

[Company approval](README.md)

## Inputs and authority

The [release reader](../../tools/credentials/routine-release/README.robot.md) supplies a
validated company release and the complete, ordered stream for the same silo and subject.
Neither check reads storage, grants permission, starts a run or appends an event.

## Run

`@opencrane/routines-company-approval/run` exports `approvedRunScopes`. Supply the routine
stream. Replay uses [the routine history rules](../../authz/main/src/routine-history.logic.ts).
Require active status, admission, no stop and the same occurrence, root, conversation,
turn and control revision. Compare the owner, assistant, payer, company connection,
profile and revisions and the company account with the saved run definition.

Return the original scopes, or `undefined` for a mismatch. Invalid history may throw
during replay. Tools must also check the routine position again before use.

## Approval

`@opencrane/routines-company-approval/approval` exports `companyApprovalFacts`.
Supply the approval stream. Require exactly three records in order.

1. Models recorded the matching `tool.approval_requested` with no missing fields.
2. Server recorded the owner's `approval.decided` with the choice `approved`.
3. Models recorded `approval.used` for the release permit.

The approval lasts more than zero and at most 900,000 milliseconds. Both the decision
and use must be recorded by expiry. The release must expire no later than the approval.
Return the use position and approval expiry in Unix milliseconds, or `undefined` on a
mismatch. Tools must compare that expiry with the current time and recheck the position.

## Tests

The [broker suite](../../../apps/server/test/routines/delivery/routine-company-broker.test.ts)
exercises both checks through the credential audit, including a stop after approval, a
changed account, a repeated use and incomplete evidence.
