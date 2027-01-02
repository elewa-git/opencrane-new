# Welcome questions and personal chat

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Agents](../../../../README.md) › [Personal agents](../../../README.md) › [Personal onboarding](../../README.md) › [Welcome questions and personal chat](../README.md) › Source

**Joining an organisation**

Sign in again → **Answer the matching question** → Wait for confirmation

A member returning to setup should land on the right page and see the question their welcome
began with. This code names the next page and checks the member's answer. A separate check
refuses a personal chat message if the welcome is not complete.

## What it is responsible for

Choose the question, check the answer and its receipt, and record archive choices. The package
runs inside Server. No Computer or model call is needed.

## Main files

- [entry.ts](entry.ts) chooses the next page after sign-in.
- [script.ts](script.ts) defines the question and answer step for each saved variant.
- [welcome.ts](welcome.ts) checks assignment, starts, answers and retries.
- [archive.ts](archive.ts) checks which completed welcome the member wants to archive.
- [welcome-required.ts](welcome-required.ts) checks personal chat before a message is saved.

## How it connects

Server asks for a page name at sign-in and redirects the member there, and makes a separate
welcome check before saving a personal chat message.

[Server](../../../../../../apps/server/src/onboarding/README.md) checks the session and sends
commands here. [Protocol](../../../../../protocol/agents/welcome/README.md) checks their
shape. [Onboarding](../../../../../protocol/agents/onboarding/README.md) supplies the page
names and [Survey](../../../../../protocol/agents/survey/README.md) sets the number of steps.
The [completion worker](../../completion/README.md) confirms the saved answer
separately.

### Business logic

- Passing the welcome check only lets the message continue to the remaining access and
  spending checks.
- The question matches the member's original assistant assignment, even when a retry is
  needed.
- A separate worker confirms the saved answer, and only a completed welcome can be archived.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
