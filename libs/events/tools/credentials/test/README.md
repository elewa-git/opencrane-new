# Tool credential examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Tool credential records](../README.md) › Tool credential examples

**Giving a tool access to an account**

Declare how credentials are renewed → **Try accepted and refused examples** → Catch an unsafe declaration

A hosted tool should start only when its credential arrangements are acceptable. These
examples cover both renewal methods, lifetime limits and declarations that contain a raw
credential. A failure could mean that a secret is being accepted in a declaration, or that
an unsuitable tool is passing the startup review.

## What it is responsible for

Test the lifetime limits and reject raw credentials during startup review.

## Main files

[startup.test.ts](startup.test.ts) checks both renewal methods and a declaration
that a reader can display but cannot accept at startup.

## How it connects

[The startup schemas](../src/startup-credentials.ts) run without a database or network.
[The registry tests](../../../../../tests/events/tools/test/credential-release.test.ts) check release evidence.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/tools/credentials/test` from the repository root.
