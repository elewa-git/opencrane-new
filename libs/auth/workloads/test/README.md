# Public key file tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Workload keys](../README.md) › Public key file tests

**Trusting requests between services**

Prepare a sample key file → **Run the launcher's key checks** → Compare acceptance or refusal

A service loads a file of public keys before it accepts signed requests. These tests check
that existing files still work when they leave out the algorithm or intended use, and that a
whole file is rejected if any key has private fields or an unsupported format. A failure
could mean that a usable file is refused or an unsafe one is loaded.

## What it is responsible for

Keep existing files usable when they omit the algorithm or intended use.
Reject a file if any key has private fields or an unsupported format.

## Main files

[Key set tests](key-set.test.ts) supply independent examples of the file format.

## How it connects

The [public key schema](../src/public-keys.ts) runs inside the
[private launcher](../../../../apps/server/src/models-main.ts). The tests
exercise it without opening a listener or using real credentials.

## How to run or test it

Run `nice -n 10 npx vitest run libs/auth/workloads/test`.
