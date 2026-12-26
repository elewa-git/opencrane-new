# People and group examples

These cases cover personal choices and the identities that remain in a group's records.

## What it is responsible for

Use independent saved examples to check both earlier formats and current command limits.

## Main files

- [Invitation choices](assistant-choice.test.ts) compares member choices with first owner setup.
- [Surveys](survey.test.ts) check the actor, the encrypted answer limits and the completion worker.
- [Group mode](group-mode.test.ts) checks group sizes, ownership and assistant settings.
- [Identifiers](ids.test.ts) compares provider, model and tool identifiers with older references.

## How it connects

The [event registry](../../../../libs/events/main/README.md) selects the saved checks.
The suite also imports the checks for new groups, grants and provider identifiers directly.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/people/test`.
The [suite guide](../README.md) includes the type check.
