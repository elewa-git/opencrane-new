# Identity

These pages help someone get into their organisation and set up its first owner.

## What it is responsible for

Show the steps a person can take with the account the browser is using.
Server checks that account before it records any change.

## Main files

[Sign-in](sign-in/README.md) offers company sign-in and checks whether a
signed-in member needs to finish setting up their assistant.

[First-owner setup](claim/README.md) checks sign-in before accepting the installer's
one-time code. A successful claim offers model setup and the workspace.

[Sign-out](elements/README.md) stops private updates in each tab before
ending the browser session.

## How it connects

[Page selection](../../README.md) opens a screen for the requested address.
[Server](../../../../../server/README.md) checks the current session and
decides whether the installation can still be claimed.

## How to run or test it

Run the identity screen tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/identity/**/*.spec.ts'
```
