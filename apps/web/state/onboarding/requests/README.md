# Saving welcome answers

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Welcome state](../README.md) › Saving welcome answers

**Sending setup changes**

Choose server route → **Send change once** → Check server reply

When a member saves a setup step, the website should show success only after the server
confirms it. These helpers send each change once and check the reply. If the reply is
missing or damaged, they treat the result as uncertain.

## What it is responsible for

Use the operation to select the endpoint. For example, restarting during
persona review goes to the survey route. An archive choice has its own
route even though it appears on the welcome screen.

## Main files

[The sender](onboarding-command.ts) selects the [shared route](../../../../../libs/protocol/agents/onboarding/src/routes.ts)
and submits the command once.
[The reply reader](onboarding-reply.ts) returns only checked data.
A malformed reply leaves the outcome uncertain.

[The types](onboarding-command.types.ts) describe which commands the sender accepts.
They combine [survey operations](../../../../../libs/protocol/agents/survey/src/choices.ts)
with the actions for starting and answering a welcome.

## How it connects

[The stores](../README.md) supply the command and the matching
[Protocol validator](../../../../../libs/protocol/agents/README.md).
They keep the command id and check it with Server if confirmation is lost.
The reader keeps private answers out of error reports.

### Business logic

```mermaid
flowchart TD
  decision{"Is the reply valid?"} -->|Yes| yesPath["Return checked result"]
  decision -->|No| noPath["Mark result uncertain"]
```

- An uncertain change may already be saved, so the browser checks with the server before
  sending it again.
- Error reports leave out private answers.

## How to run or test it

Run the [onboarding tests](../README.md#how-to-run-or-test-it).
[Routing tests](onboarding-command.spec.ts) cover each operation.
[Reply tests](onboarding-reply.spec.ts) cover valid and damaged replies.
