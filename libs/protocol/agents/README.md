# Messages about assistants

This part of [Protocol](../README.md) describes the answers a person can
reopen during setup and the assistants they can choose for a session.
The checks run in the browser.
[Agents](../../agents/personal/onboarding/README.md) decides which answers
are current and when the member can move on to persona review.

## What it is responsible for

- Distinguish the choices a member sees from the grants shown to an administrator.
- Check progress and distinguish the four kinds of saved survey answer.
- Check that a persona matches the current survey before offering approval.
- Recognise a saved welcome chat and the result of an archive choice.
- Keep these checks independent of how the website presents a question.

## Main files

[Shared assistants](shared/README.md) checks model choices and the receipt
for a new assistant. The session picker reads a smaller set of fields.

[Survey](survey/README.md) checks answers and requests for changes.
[Welcome](welcome/README.md) checks the saved chat and receipts.
[Onboarding](onboarding/README.md) checks the next page and names the setup routes.
[Progress](progress/README.md) checks the saved answers or a summary of the steps.
[Persona](persona/README.md) checks the current revision before approval.

## How it connects

[Server](../../../apps/server/src/onboarding/routes.ts) checks access and
returns saved progress. [The survey](../../../apps/web/src/app/features/agents/welcome/README.md)
reads each answer in memory. A recognised writing style fills in the member’s
choices. If the reply contains an unfamiliar tone, the form shows the initial
choices. Checking that reply cannot change the saved answer.

The [domain map](../../../docs/architecture/areas.md) explains how the
business libraries and the libraries supporting them fit together.

## How to run or test it

Run the [answer tests](survey/test/survey.test.ts) and
[assistant list tests](shared/test/README.md) from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/persona/test
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/welcome/test
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/survey/test
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/progress/test
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/shared/test
```
