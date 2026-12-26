# Workload key definitions

Keep the issuer and the recipient of a signed pass in agreement.

## What it is responsible for

Name the signature algorithm used by OpenCrane services.

## Main files

[Public keys](public-keys.ts) defines the signature algorithm for both sides.
The same file checks the list of public keys before a service accepts requests.

## How it connects

[Auth](../../main/src/tokens.ts) imports the definition before signing a pass
or verifying its signature. The calling service supplies the key material.

## How to run or test it

Run `nice -n 10 npx vitest run libs/auth/main/test/tokens.test.ts`.
