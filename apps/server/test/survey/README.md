# Survey replies in HTTP tests

Follow the responses a member receives when saving survey answers or reviewing
the text proposed for a personal assistant.

## What it is responsible for

Describe the expected replies. A test can use the position of a saved change to
check that a later request handles an outdated revision correctly.

## Main files

[answers.ts](answers.ts) supplies an example member session and the four survey steps.
[receipts.types.ts](receipts.types.ts) identifies a revision, its text and its
place in the list of earlier revisions.

## How it connects

[The survey tests](../survey-http.test.ts) read these fields from HTTP responses.
The [onboarding package](../../../../libs/agents/personal/onboarding/README.md)
checks the saved answers. These types only describe what the tests read.

## How to run or test it

From the repository root, run the survey tests with the local test services.

```sh
nice -n 10 npx vitest run apps/server/test/survey-http.test.ts
```
