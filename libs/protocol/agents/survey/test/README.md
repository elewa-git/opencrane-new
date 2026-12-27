# Survey answers, commands and receipts

The [survey checks](../README.md) run in memory. These examples use the same
messages as the form and the service, without reading a real member’s answers.

## What it is responsible for

Check the four saved answers and the requests to change the survey or persona.
Keep a missing confirmation distinct from a saved change.

## Main files

[Survey examples](survey.test.ts) spell out the choices, operations and result
names independently of the validators. A change to the accepted values must
still match the messages a caller sends.

## How it connects

The examples import the [answer checks](../src/survey.ts) and
[command checks](../src/survey-commands.ts) directly. The [progress tests](../../onboarding/test/README.md)
cover reopening an answer after leaving the survey.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/survey/test`
from the repository root. No browser, event log or running Server is needed.
