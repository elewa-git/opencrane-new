# Check an assistant against the saved account choice

Use the same decision when offering a tool and releasing its credential.

## What it is responsible for

Keep an explicit list separate from an older selection that has no list.
Only the older selection needs the assistant's creation as proof of ownership.

## Main files

[personal-key-consent.ts](personal-key-consent.ts) reads the saved choice,
checks an assistant and keeps the first creation record for older selections.

[PersonalKeyConsent](personal-key-consent.types.ts) keeps an omitted assistant list
distinct from an explicit decision to allow nobody.

## How it connects

[Assistant events](../../../../events/agents/main/README.md) describe the original owner.
[Event Store](../../../../event-store/main/README.md) checks for later events within
the caller's deadline. [Tool offers](../../../offers/README.md) decides what to show.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) to verify what
a member sees before and after withdrawing consent.
