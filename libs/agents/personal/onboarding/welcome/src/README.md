# Welcome questions and personal chat

Resume setup on the correct page. Ask the question that matches the member’s original
assistant assignment and keep personal chat closed until the member finishes.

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

[Server](../../../../../../apps/server/src/onboarding/README.md) checks the session and sends
commands here. [Protocol](../../../../../protocol/agents/welcome/README.md) checks their
shape. [Onboarding](../../../../../protocol/agents/onboarding/README.md) supplies the page
names and [Survey](../../../../../protocol/agents/survey/README.md) sets the number of steps.
The [completion worker](../../completion/README.md) confirms the saved answer
separately.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
