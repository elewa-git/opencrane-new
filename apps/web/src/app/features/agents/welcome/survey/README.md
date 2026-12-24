# The welcome questionnaire

Ask a new member how their assistant should work.

## What it is responsible for

Show the next step, send edits to its draft and move keyboard focus
to the heading when the step changes. Let the member review choices
that would clear later answers.

## Main files

[The component](survey.component.ts) forwards input and navigation.
[The form](survey.component.html) shows each step and any messages.
[The styles](survey.component.css) lay out the choices.

## How it connects

The [survey store](../../../../../../state/onboarding/survey/README.md)
reads saved answers and submits changes. When the member has finished,
the page links to [persona review](../persona/README.md).

## How to run or test it

Run the [welcome checks](../README.md#how-to-run-or-test-it).
[Screen tests](test/README.md) cover all four steps and recovery.
