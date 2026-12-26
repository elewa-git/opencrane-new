# Tool credential examples

Keep independent records so a mistaken wire value changes the result of a test.

## What it is responsible for

Test the lifetime limits and reject raw credentials during startup review.

## Main files

[startup.test.ts](startup.test.ts) checks both renewal methods and a declaration
that a reader can display but cannot accept at startup.

## How it connects

[The startup schemas](../src/startup-credentials.ts) run without a database or network.
[The registry tests](../../../../../tests/events/tools/test/credential-release.test.ts) check release evidence.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/tools/credentials/test` from the repository root.
