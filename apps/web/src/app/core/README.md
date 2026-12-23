# Browser helpers

Pages use these helpers to show the organisation name, navigate and wait for
a saved change to become visible. The [live connection](../../../state/connection/README.md)
handles messages that arrive from Server while a page is open.

## What it is responsible for

Keep the browser-specific details out of page decisions. Let tests replace
navigation and let a page cancel a wait when its owner leaves.

## Main files

- [Organisation name](organisation-name.ts) reads the public name supplied by the installation.
- [Navigation](navigate.ts) supplies browser navigation and links that change the chat address
  without reloading.
- [Read retry](read-retry.ts) spaces attempts and stops when time runs out or a page closes.

## How it connects

[Sign-in](../features/identity/sign-in/README.md) uses navigation.
[People](../../../state/people/README.md) and [chat](../chat/README.md) wait briefly
when Server has accepted a change and the next read may still show the previous state.
The caller decides whether another read is appropriate.

## How to run or test it

Run the [wait tests](read-retry.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='app/core/read-retry.spec.ts'
```
