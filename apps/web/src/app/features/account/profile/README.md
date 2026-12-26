# Member profile

The Account page shows who signed in, which groups they belong to and
whether they have a personal assistant.

## What it is responsible for

Keep private details hidden until the current account check succeeds.
Show the next welcome step when the member still needs to complete it.

## Main files

The [screen](account-screen.component.ts) tells the store when the tab
becomes hidden or visible. The [template](account-screen.component.html)
renders the checked details and offers recovery when a read fails.

## How it connects

The [account store](../../../../../state/account/README.md) reads the
membership from Server. The [budget and plan cards](../elements/README.md)
open only after that check succeeds.

## How to run or test it

Run the [profile tests](account-screen.component.spec.ts) with the
[Account command](../README.md#how-to-run-or-test-it). Check that losing
access removes the private details.
