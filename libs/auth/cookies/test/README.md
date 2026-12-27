# Cookie header tests

Check the headers Server exchanges with a browser.

## What it is responsible for

Verify expiry at the original path and the browser protections. Keep duplicate
names, empty values and embedded equals signs intact. Check how the reader
handles missing headers and malformed escapes.

## Main files

[Header examples](cookies.test.ts) supply literal requests and check the
response text independently.

## How it connects

These tests call the [header helpers](../src/cookies.ts) directly.
[Session tests](../../main/test/session.test.ts) cover the caller’s decision
to accept or refuse a cookie.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/auth/cookies/test` from the
repository root. The tests need no sign-in provider.
