# Proof for a tool retry

The gateway can lose a response after the tool has already acted. Repeating
the call in that case could make the same change twice.

## What it is responsible for

Accept only the two recorded refusals that show the tool did not receive
the call. Missing or conflicting evidence cannot establish this.

## Main files

[The refusal tests](non-dispatch.test.ts) try every combination of outcome
and evidence, including a missing value in either field.
[The retry tests](saved-retry.test.ts) check who recorded the request,
which event came last and whether the call is still approved.

## How it connects

[The status reader](../src/original-call-status.ts) and
[waiting call checks](../src/waiting.ts) use the same rule. The tests supply
independent wire values. They need no running service.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/approvals/test` from the root.
