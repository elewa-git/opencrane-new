# Verifying publisher signatures

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Publisher verification](../README.md) › Verifying publisher signatures

**Approving a hosted tool image**

Sign a test image → **Alter files or trust settings** → Confirm the verifier's response

Signature checks matter most when something has been tampered with. These tests sign real
local images, then damage files, remove them or change the operator's settings. A failure
could mean that the verifier contacts the network, believes a forged success message, or
accepts a different image or a revoked key.

## What it is responsible for

Prove that verification stays offline, ignores a forged success message
and refuses a different image or a revoked key.

## Main files

[hosted-verification.test.ts](hosted-verification.test.ts) builds test images,
signs them and checks how the verifier treats damaged or missing files.

## How it connects

Developers run these tests on Linux with the approved Cosign binary when changing the
publisher check that the image worker relies on.

The [tests](hosted-verification.test.ts) use the
[approved Cosign binary](../../../../../scripts/fetch-cosign.sh) and `strace`
on Linux. See the [package guide](../README.md) for how the worker uses the result.

## How to run or test it

Run the cases from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/images/verification/test
```
