# Website state

The website keeps drafts, requests and the results a person sees in the browser.
A store is a TypeScript class that holds this state for a screen or workflow.
Angular signals tell the screen when a value changes.

## What it is responsible for

- Keep screen state private to Web. Other applications share the contracts in
  [Protocol](../../../libs/protocol/README.md).
- Keep tests for a store beside it so a change to a draft can be checked without
  opening the entire website.

## Main files

[Onboarding](onboarding/README.md) covers the survey draft and how it reacts to
the member's sign-in details.

## How it connects

A screen passes a person's actions to its store and reads back the resulting
values. Closing the page discards temporary state. Only Server can confirm a
saved answer. The [Web guide](../README.md) explains where the data comes from.

## How to run or test it

From the repository root, run the Angular tests with
`nice -n 10 npm test -w apps/web -- --watch=false`.
Use `--list-tests` to check which files Angular found.
