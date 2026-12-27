# Admission checks

[Hosted admission](../README.md) matches the worker’s evidence to the
installation before a tool list can be trusted.

## What it is responsible for

Read the image decision, request a check, claim one current attempt and
prepare the result. The Ops writer owns the final write.

## Main files

- [Image reader](hosted-image-reader.ts) rebuilds a decision from the saved records.
- [Retry command](hosted-request.ts) checks the member and the installation revision.
- [Scanner](image-scan.ts) claims the attempt and checks the supplied evidence.
- [Private history](hosted-admission.ts) checks the original writer, claims and dates.
- [Evidence types](hosted-admission.types.ts) describe the submitted and confirmed results.

## How it connects

[Image records](../../../../events/tools/images/README.md) describe each saved
attempt. [Tool review](../../../review/README.md) checks permission for a retry.
[Ops](../../../../../apps/ops/src/dispatcher/images/README.md) verifies the evidence
and appends the result to the same stream.

## How to run or test it

Use the [admission tests](../README.md#how-to-run-or-test-it) and the
[import checks](../README.robot.md#verification).
