# Signed page positions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [List pagination](../README.md) › Signed page positions

**Browsing a long list**

Reach the last visible row → **Check the signed position** → Load the following rows

Someone scrolling through a list expects the next page to begin where the last one ended.
Checking the signed position they send back prevents it from being used with a different
list. A new position is then signed for the page after that.

## What it is responsible for

Keep each page tied to one description of a list. The caller checks access
and decides which two positions identify the last visible row.

## Main files

[The token reader](list-cursor.ts) checks a supplied position and signs the next one.

## How it connects

List readers on Server supply the secret and the list identity, then handle a changed view
before returning any rows.

The [list readers](../README.robot.md#issuers) run on Server and supply the secret
and list identity. Each reader handles a changed view before returning rows.

### Business logic

- Each position is tied to one description of a list.

<details>
<summary>Technical details</summary>

A member can pick up where they left off when the view still matches.

</details>

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
