# Welcome questions and completion

A saved answer can still be waiting for confirmation.

## What it is responsible for

Choose the question for the saved script. Check which answer is current and
keep normal delivery and recovery from completing it twice.

## Main files

- [welcome-required.ts](welcome-required.ts) checks completion before a personal chat can start.
- [welcome.ts](welcome.ts) starts the welcome and checks the answer and receipt.
- [archive.ts](archive.ts) checks the previous archive position before saving a choice.
- [script.ts](script.ts) lists the question and step for each variant.
- [welcome-completion.ts](welcome-completion.ts) checks the answer and saves completion.
- [welcome-recovery.ts](welcome-recovery.ts) restores missing jobs and retries failed jobs.

## How it connects

The [server](../../../../../../apps/server/src/onboarding/README.md) reads the script.
[Protocol](../../../../../protocol/agents/onboarding/README.md) checks the command
fields before the handler checks the member’s saved progress.
[People](../../../../../people/main/README.robot.md#personal-assistant-id)
supplies the expected assistant ID for both assignment and completion.
[Ops](../../../../../../apps/ops/README.md) registers the handler and starts recovery.
[Handlers](../../../../../handlers/README.md) supplies the queue and delivery receipts.

## How to run or test it

Run the [package tests](../../README.md#how-to-run-or-test-it) with PostgreSQL and NATS.
