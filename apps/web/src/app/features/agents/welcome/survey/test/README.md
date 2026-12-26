# Testing the welcome questionnaire

Exercise the form with controlled replies across all four survey steps.

## What it is responsible for

Check which values the form submits, what happens to unsaved text
and where focus moves after a save or a refusal.

## Main files

[Survey](survey.component.spec.ts) covers names, navigation and lost saves.
[Work](survey-work.spec.ts) covers group changes and delayed reads.
[Style and tasks](survey-style-tasks.spec.ts) covers the final choices.

## How it connects

The tests render [the form](../README.md) with Angular and intercept
the requests from [its store](../../../../../../../state/onboarding/survey/README.md).
They need no running Server.

## How to run or test it

Run the [welcome checks](../../README.md#how-to-run-or-test-it)
to include these tests alongside the store and other screens.
