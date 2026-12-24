# Personal ChatGPT connection

A member can check the current ChatGPT link from Account or Spending
and decide whether to keep using it.

## What it is responsible for

Offer consent or disconnection according to the latest reply.
Tell the page when the member needs to sign in again.

## Main files

The [card](chatgpt-connection.component.ts) opens the checked sign-in address.
The [template](chatgpt-connection.component.html) asks for confirmation
before removing a link.

## How it connects

The [plan store](../../../../../../state/account/plan/README.md) checks the
result with Server. The [usage display](../usage/README.md) explains the
limits reported for a linked account.

## How to run or test it

Run the [control tests](../README.md#how-to-run-or-test-it). The
[connection tests](chatgpt-connection.component.spec.ts) cover consent,
late replies and accounts that can no longer be opened.
