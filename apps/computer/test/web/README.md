# Web access

Route requests through the approved proxy and keep browser data separate for each user.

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

Follow the checks into [the web code](../../src/web/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/web
```
