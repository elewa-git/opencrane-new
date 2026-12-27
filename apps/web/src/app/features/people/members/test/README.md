# Member screen tests

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [People and groups](../../README.md) › [Member details](../README.md) › Member screen tests

**Checking member management**

Open a member page with test replies → **Confirm a role change or removal** → Check the controls while requests are pending

Changing a role or removing someone affects what that person can reach, so the page must
show the right information and controls. These tests act as an administrator using the
visible page. A failure could mean that someone sees details they should lose, or that a
review or pending change behaves incorrectly.

## What it is responsible for

Exercise the visible controls, including the consequences of confirming a change while
requests are pending.

## Main files

[Screen tests](member-detail-screen.component.spec.ts) cover details and access. [Role
tests](member-role.spec.ts) and [departure tests](member-departure.spec.ts) exercise the
two reviews.

## How it connects

The member page passes its requests to the member store, and prepared replies stand in for
Server during these tests.

The [member screen](../README.md) delegates requests to the [member
store](../../../../../../state/people/members/README.md). Test replies stand in for
Server.

## How to run or test it

Run the [screen and store tests](../README.md#how-to-run-or-test-it) together.
