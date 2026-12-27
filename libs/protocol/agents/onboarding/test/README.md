# Choosing a setup page

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Personal setup pages and routes](../README.md) › Choosing a setup page

**Completing personal setup**

Receive a page name → **Check it is allowed** → Accept or refuse it

After sign-in, a member should only be sent to a setup screen that Web knows. These examples
check that known pages are accepted and that missing choices or other addresses are refused.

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

### Business logic

- The known pages are survey, persona, welcome and workspace.
- A reply may include extra fields that Web does not yet use.
- A failed example may mean that a valid page is refused or an unknown address is accepted.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/onboarding/test`
from the repository root. These cases need no running services.
