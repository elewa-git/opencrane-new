# Testing the welcome questionnaire

[OpenCrane](../../../../../../../../../README.md) › [Applications](../../../../../../../../README.md) › [Web](../../../../../../../README.md) › [Website startup and styles](../../../../../../README.md) › [Website pages](../../../../../README.md) › [Website features](../../../../README.md) › [Setting up a personal assistant](../../../README.md) › [Welcome survey, persona review and chat](../../README.md) › [The welcome questionnaire](../README.md) › Testing the welcome questionnaire

**Testing the welcome questionnaire**

Render survey form → **Simulate replies across four steps** → Verify submissions and focus

Angular form tests exercise all four questionnaire steps using intercepted replies with no
running server. They check names, work groups, writing style, tasks, delayed reads and lost
saves alongside submitted values, unsaved text and keyboard focus. Failures warn that the
form could submit wrong answers, drop drafts or strand keyboard focus after a refusal.

## What it is responsible for

Check which values the form submits, what happens to unsaved text
and where focus moves after a save or a refusal.

## Main files

[Survey](survey.component.spec.ts) covers names, navigation and lost saves.
[Work](survey-work.spec.ts) covers group changes and delayed reads.
[Style and tasks](survey-style-tasks.spec.ts) covers the final choices.

## How it connects

They mount the live questionnaire component and intercept requests made by its survey store.

The tests render [the form](../README.md) with Angular and intercept
the requests from [its store](../../../../../../../state/onboarding/survey/README.md).
They need no running Server.

## How to run or test it

Run the [welcome checks](../../README.md#how-to-run-or-test-it)
to include these tests alongside the store and other screens.
