# Workload key definitions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Auth](../../README.md) › [Workload keys](../README.md) › Workload key definitions

**Trusting requests between services**

Load the public key list → **Apply the shared key rules** → Verify a signed pass

A signed pass is useful only when the service that issues it and the service that receives
it follow the same rules. This code names the signature algorithm they share and checks the
list of public keys before requests are accepted.

## What it is responsible for

Name the signature algorithm used by OpenCrane services.

## Main files

[Public keys](public-keys.ts) defines the signature algorithm for both sides.
The same file checks the list of public keys before a service accepts requests.

## How it connects

[Auth](../../tokens/src/tokens.ts) imports the definition before signing a pass
or verifying its signature. The calling service supplies the key material.

## How to run or test it

Run `nice -n 10 npx vitest run libs/auth/tokens/test/tokens.test.ts`.
