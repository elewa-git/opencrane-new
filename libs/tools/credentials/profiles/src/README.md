# Compare and save personal profiles

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal tool profiles](../README.md) › Compare and save personal profiles

**Connecting a personal tool account**

Caller supplies the account details → **Check access and save the profile** → Return a receipt to the caller

A member's profile should change only while their access is still valid. This code compares
the recorded account details, checks access and saves the change. It then confirms that the
saved event is the change the caller asked for.

## What it is responsible for

Interpret the verified account fields and return a receipt for a matching
profile change. Leave credential custody and provider calls to the caller.

## Main files

- [Account checks](account.ts) compare issuer, subject and the selected profile.
- [Profile types](profile.types.ts) name the account identity and required write conditions.
- [Profile write](append.ts) checks access, performs the append and confirms the saved event.

## How it connects

Callers keep custody of the credential and contact the provider themselves, then use the
receipt as confirmation of the saved change.

The [event definitions](../../../../events/connections/main/README.md) describe
saved profiles. [People](../../../../people/README.md) checks current membership.
The [Event Store](../../../../event-store/README.md) records the change.
[Protocol](../../../../protocol/tools/personal/src/personal-connections.ts) names the verification
states returned with the saved revision.

### Business logic

```mermaid
flowchart TD
  decision{"Does the saved event match the change?"} -->|Yes| yesPath["Return a receipt"]
  decision -->|No| noPath["Give no receipt"]
```

- Accounts are compared by both issuer and subject.
- The save goes ahead only while its access conditions are met.
- A receipt is returned only for a matching profile change.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) with the local test services.
