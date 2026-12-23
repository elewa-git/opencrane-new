# Personal onboarding

Provide the welcome questions and confirm saved answers for new members.
The question depends on whether the member had a personal assistant when welcome began.
A worker checks the saved answer before recording completion. The member can leave
the page while the worker finishes. No computer or model call is needed.

## What it is responsible for

Use the saved script and answer to decide whether the worker can confirm completion.

## Main files

[Welcome](welcome/README.md) contains the questions, completion checks and recovery.

## How it connects

The [onboarding routes](../../../../../apps/server/src/onboarding/README.md)
save the member's answer. The worker reads it back before confirming it.

## How to run or test it

Run the [HTTP and recovery tests](../../../README.md#how-to-run-or-test-it).
