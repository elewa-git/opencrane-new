# Survey answers, commands and receipts

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Welcome survey answers](../README.md) › Survey answers, commands and receipts

**Setting up a personal assistant**

Prepare sample answers and commands → **Run the survey checks** → Compare the results with accepted values

The survey form and the service behind it must agree on what counts as a valid answer. These
tests spell out the accepted choices, operations and results separately from the checks
themselves. A failure could mean that the form and the service no longer agree, or that a
missing confirmation could be mistaken for a saved change.

## What it is responsible for

Check the four saved answers and the requests to change the survey or persona.
Keep a missing confirmation distinct from a saved change.

## Main files

[Survey examples](survey.test.ts) spell out the choices, operations and result
names independently of the validators. A change to the accepted values must
still match the messages a caller sends.

## How it connects

Developers run these examples in memory after changing survey messages, and no real member's
answers are used.

The examples import the [answer checks](../src/survey.ts) and
[command checks](../src/survey-commands.ts) directly. The [progress tests](../../progress/test/README.md)
cover reopening an answer after leaving the survey.

<details>
<summary>Technical details</summary>

The [survey checks](../README.md) run in memory. These examples use the same
messages as the form and the service, without reading a real member’s answers.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/survey/test`
from the repository root. No browser, event log or running Server is needed.
