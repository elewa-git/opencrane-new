# People and group examples

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Event registry tests](../../README.md) › [People and membership records](../README.md) › People and group examples

**Joining an organisation**

Record a member's choices → **Test identities and group limits** → Read the member's group history

Joining an organisation leaves records of a person's choices, survey answers and groups.
These examples check both earlier formats and the limits placed on new requests. A failure
could mean that survey answers are accepted from the wrong person, that a group exceeds its
limits or that an older reference stops working.

## What it is responsible for

Use independent saved examples to check both earlier formats and current command limits.

## Main files

- [Invitation choices](assistant-choice.test.ts) compares member choices with first owner setup.
- [Surveys](survey.test.ts) check the actor, the encrypted answer limits and the completion worker.
- [Group mode](group-mode.test.ts) checks group sizes, ownership and assistant settings.
- [Identifiers](ids.test.ts) compares provider, model and tool identifiers with older references.

## How it connects

The event registry selects the saved checks, and the suite also calls the checks for new
groups, grants and provider identifiers directly.

The [event registry](../../../../libs/events/main/README.md) selects the saved checks.
The suite also imports the checks for new groups, grants and provider identifiers directly.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/people/test`.
The [suite guide](../README.md) includes the type check.
