# Choosing a setup page

Check the next screen Web can safely open after sign-in.

## What it is responsible for

Keep accepted page names explicit. Reject arbitrary addresses and missing
choices while allowing a reply to include fields Web does not yet use.

## Main files

[Entry examples](onboarding-entry.test.ts) cover survey, persona, welcome and
workspace, plus local and external addresses that must be refused.

## How it connects

The examples use [the entry check](../src/entry.ts) in memory.
The [Server survey tests](../../../../../apps/server/test/survey/README.md)
exercise the HTTP routes and sign-in redirect.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`
from the repository root. These cases need no running services.
