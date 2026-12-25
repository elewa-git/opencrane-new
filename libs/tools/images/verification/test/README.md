# Verifying publisher signatures

These checks exercise a real local signature and changes to the image and operator settings.

## What it is responsible for

Prove that verification stays offline, ignores a forged success message
and refuses a different image or a revoked key.

## Main files

[hosted-verification.test.ts](hosted-verification.test.ts) builds test images,
signs them and checks how the verifier treats damaged or missing files.

## How it connects

The [tests](hosted-verification.test.ts) use the
[approved Cosign binary](../../../../../scripts/fetch-cosign.sh) and `strace`
on Linux. See the [package guide](../README.md) for how the worker uses the result.

## How to run or test it

Run the cases from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/verification/test
```
