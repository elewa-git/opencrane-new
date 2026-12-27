# Proof for a tool retry

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool approvals](../README.md) › Proof for a tool retry

**Approving a tool action in chat**

Prepare possible call outcomes → **Check the evidence for each one** → Accept only proof of no delivery

A tool may finish its work even though its reply is lost, so repeating the call could make
the same change twice. These tests try every combination of outcome and evidence, including
missing values. Only two recorded refusals show that the tool never received the call. A
failure could mean that a member is offered a retry without that proof.

## What it is responsible for

Accept only the two recorded refusals that show the tool did not receive
the call. Missing or conflicting evidence cannot establish this.

## Main files

[The refusal tests](retry.test.ts) try every combination of outcome
and evidence, including a missing value in either field.
The same tests check who recorded the request,
which event came last and whether the call is still approved.

## How it connects

The status reader and the waiting call checks use the same rule for this proof. The tests
also check who recorded the request, which event came last and whether the call is still
approved.

[The status reader](../src/original-call-status.ts) and
[waiting call checks](../src/waiting.ts) use the same rule. The tests supply
independent wire values. They need no running service.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/approvals/test` from the root.
