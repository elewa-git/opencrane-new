# Member screen tests

Check what an administrator can see and do on a member page.

## What it is responsible for

Exercise the visible controls, including the consequences of confirming a change while
requests are pending.

## Main files

[Screen tests](member-detail-screen.component.spec.ts) cover details and access. [Role
tests](member-role.spec.ts) and [departure tests](member-departure.spec.ts) exercise the
two reviews.

## How it connects

The [member screen](../README.md) delegates requests to the [member
store](../../../../../../state/people/members/README.md). Test replies stand in for
Server.

## How to run or test it

Run the [screen and store tests](../README.md#how-to-run-or-test-it) together.
