# Local tool image checks

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Background workers](../../../README.md) › [Workers and operator commands](../../README.md) › [Dispatcher setup](../README.md) › Local tool image checks

**Checking a tool image**

A tool image is registered → **Local programs inspect its files** → The checked result is saved

A tool image could contain malware or an unsafe archive. Before its result is saved,
programs installed beside the dispatcher check the image, its licences and every file inside
it. The worker then has evidence for the exact image it was asked to check.

## What it is responsible for

Start each program without a shell. Keep the arguments and limits selected
by the verifier that checked its files. Check every file for malware and
save the result only when this worker holds the original proof.

## Main files

- [checks.ts](checks.ts) starts Cosign, Syft, the licence checker and Grype.
- [image-walk.ts](image-walk.ts) checks the layers and issues proof for a clean result.
- [image-walk.py](image-walk.py) reads regular files and rejects unsafe archives.
- [image-admission-writer.ts](image-admission-writer.ts) checks the proof and saves the result.

## How it connects

The private worker asks Hosted admission to claim the attempt and check the saved
registration, then uses the receipts from these checks to record the result.

The [dispatcher](../hosted-image-inputs.ts) selects a registered image. The
[input checks](../../../../../libs/tools/images/inputs/src/checks.ts) ask
the tools to verify that image and return receipts to the worker.
The [private worker](../../../../../infra/clamav/image-worker.mjs) asks
[Hosted admission](../../../../../libs/tools/hosted/admission/src/image-scan.ts)
to claim this attempt and check the saved registration. Only the
[malware client](../../../../../libs/tools/images/malware/README.md)
sends individual files to the scanner.

### Business logic

- Unsafe archives are rejected while their files are being read.
- Every file is checked for malware, and only the malware client sends individual files to
  the scanner.
- A result is saved only when this worker holds the original proof.

## How to run or test it

Use the [Ops test instructions](../../../README.robot.md#hosted-image-check-jobs)
to run the local checks with the pinned tools and a disposable database.
