# Member profile

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Personal settings](../README.md) › Member profile

**Joining an organisation**

Sign in to OpenCrane → **Check profile and groups** → Complete the welcome step

After signing in, a new member can check that OpenCrane recognises the right person and
groups. This page shows those details, says whether a personal assistant is assigned and
points to any unfinished welcome step.

## What it is responsible for

Keep private details hidden until the current account check succeeds.
Show the next welcome step when the member still needs to complete it.

## Main files

The [screen](account-screen.component.ts) tells the store when the tab
becomes hidden or visible. The [template](account-screen.component.html)
renders the checked details and offers recovery when a read fails.

## How it connects

The profile is the first part of Account, and the budget and plan cards open only after its
account check succeeds.

The [account store](../../../../../state/account/README.md) reads the
membership from Server. The [budget and plan cards](../elements/README.md)
open only after that check succeeds.

### Business logic

```mermaid
flowchart TD
  decision{"Did the account check succeed?"} -->|Yes| yesPath["Show profile and budget"]
  decision -->|No| noPath["Keep details hidden"]
```

- Private details stay hidden until the current account check succeeds, and they are removed
  if access is lost.
- When a read fails, the page offers a way to recover.
- The next welcome step appears only while the member still needs to complete it.

## How to run or test it

Run the [profile tests](account-screen.component.spec.ts) with the
[Account command](../README.md#how-to-run-or-test-it). Check that losing
access removes the private details.
