# Compare and save personal profiles

Match a recorded account and confirm a conditional profile change.

## What it is responsible for

Interpret the verified account fields and return a receipt for a matching
profile change. Leave credential custody and provider calls to the caller.

## Main files

- [Account checks](account.ts) compare issuer, subject and the selected profile.
- [Profile types](profile.types.ts) name the account identity and required write conditions.
- [Profile write](append.ts) checks access, performs the append and confirms the saved event.

## How it connects

The [event definitions](../../../../events/connections/main/README.md) describe
saved profiles. [People](../../../../people/README.md) checks current membership.
The [Event Store](../../../../event-store/README.md) records the change.
[Protocol](../../../../protocol/tools/personal/src/personal-connections.ts) names the verification
states returned with the saved revision.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) with the local test services.
