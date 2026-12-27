# The welcome questionnaire

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Setting up a personal assistant](../../README.md) › [Welcome survey, persona review and chat](../README.md) › The welcome questionnaire

**Describing assistant preferences**

Start welcome setup → **Answer four survey steps** → Open instructions review

New members use this form to describe their work and how they want their assistant to help.
Their answers are used to draft the assistant's instructions. The form guides them through
four steps and lets them change earlier answers.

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

### Business logic

```mermaid
flowchart TD
  decision{"Would this clear later answers?"} -->|Yes| yesPath["Ask for confirmation"]
  decision -->|No| noPath["Try to save"]
```

- Changing an earlier answer can clear later steps, so the browser asks for confirmation
  when required.
- Other edits can still fail, and the form shows a message about the result.

## How to run or test it

Run the [welcome checks](../README.md#how-to-run-or-test-it).
[Screen tests](test/README.md) cover all four steps and recovery.
