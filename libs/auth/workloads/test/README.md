# Public key file tests

Check what a service can load before it accepts signed requests.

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
