# Local tool image checks

Run the checks that need programs installed alongside the Ops dispatcher.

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

The [dispatcher](../hosted-image-inputs.ts) selects a registered image. The
[input checks](../../../../../libs/tools/images/inputs/src/checks.ts) ask
the tools to verify that image and return receipts to the worker.
The [private worker](../../../../../infra/clamav/image-worker.mjs) asks
[Hosted admission](../../../../../libs/tools/hosted/admission/src/image-scan.ts)
to claim this attempt and check the saved registration. Only the
[malware client](../../../../../libs/tools/images/malware/README.md)
sends individual files to the scanner.

## How to run or test it

Use the [Ops test instructions](../../../README.robot.md#hosted-image-check-jobs)
to run the local checks with the pinned tools and a disposable database.
