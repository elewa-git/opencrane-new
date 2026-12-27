# Check an assistant against the saved account choice

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal tool account consent](../README.md) › Check an assistant against the saved account choice

**Checking consent for a personal account**

Read the member's saved choice → **Match it to the assistant** → Offer or withhold the tool

A member's decision should have the same effect when a tool is offered and when its
credential is released. One shared check reads the saved choice and gives both steps the
same answer.

## What it is responsible for

Keep an explicit list separate from an older selection that has no list.
Only the older selection needs the assistant's creation as proof of ownership.

## Main files

[personal-key-consent.ts](personal-key-consent.ts) reads the saved choice,
checks an assistant and keeps the first creation record for older selections.

[PersonalKeyConsent](personal-key-consent.types.ts) keeps an omitted assistant list
distinct from an explicit decision to allow nobody.

## How it connects

Tool offers uses the result to decide what to show, and the release step checks it again.

[Assistant events](../../../../events/agents/main/README.md) describe the original owner.
[Event Store](../../../../event-store/main/README.md) checks for later events within
the caller's deadline. [Tool offers](../../../offers/README.md) decides what to show.

### Business logic

- An empty list allows no assistant to use the account.
- Older choices with no list need the assistant's creation record as proof of ownership.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it) to verify what
a member sees before and after withdrawing consent.
