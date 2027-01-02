# Cookie header tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Browser cookie headers](../README.md) › Cookie header tests

**Signing in to OpenCrane**

Supply a sample browser request → **Read or prepare the header** → Compare it with expected text

People stay signed in only if the server and browser agree on their cookies. These tests
compare real header text with the expected result, including duplicate names, empty values
and damaged input. A failure could mean that a valid sign-in is missed, a browser protection
is lost or a cookie survives signing out.

## What it is responsible for

Verify expiry at the original path and the browser protections. Keep duplicate
names, empty values and embedded equals signs intact. Check how the reader
handles missing headers and malformed escapes.

## Main files

[Header examples](cookies.test.ts) supply literal requests and check the
response text independently.

## How it connects

These tests call the [header helpers](../src/cookies.ts) directly.
[Session tests](../../sessions/test/session.test.ts) cover the caller’s decision
to accept or refuse a cookie.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/auth/cookies/test` from the
repository root. The tests need no sign-in provider.
