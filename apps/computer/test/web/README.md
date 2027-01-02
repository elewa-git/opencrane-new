# Web access

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Web access

**Testing web access and user separation**

Assistant requests a web page → **Check the approved proxy is used** → Check each user's data stays separate

An assistant's computer may need to fetch web pages for the person who asked. These tests
check that its requests go through the approved proxy, which enforces the request limits.
They also check that browser data and command credentials stay with that person, because a
mix-up could expose them to someone else.

## What it is responsible for

The proxy enforces the request limits. Browser storage and command credentials must stay
with the user who initiated the request.

## Main files

- [Web command users](web-command-users.test.ts)
- [Web fetch](web-fetch.test.ts)
- [Web requests](web-requests.test.ts)
- [Web storage](web-storage.test.ts)
- [Web template](web-template.test.ts)

## How it connects

Developers changing web access use the results to see whether proxy routing and the
separation between users still hold.

Follow the checks into [the web code](../../src/web/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/web
```
