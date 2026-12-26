# Local tool image checks

Run the checks that need programs installed alongside the Ops dispatcher.

## What it is responsible for

Start each program without a shell. Keep the arguments and limits selected
by the verifier that checked its files.

## Main files

[checks.ts](checks.ts) starts Cosign, Syft, the licence checker and Grype.

## How it connects

The [dispatcher](../hosted-image-inputs.ts) selects a registered image. The
[input checks](../../../../../libs/tools/images/inputs/src/checks.ts) ask
the tools to verify that image and return receipts to the worker.

## How to run or test it

Use the [Ops test instructions](../../../README.robot.md#hosted-image-check-jobs)
to run the local checks with the pinned tools and a disposable database.
