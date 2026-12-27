# Admission checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tools](../../README.md) › [Hosted image admission](../README.md) › Admission checks

**Publishing a hosted tool**

Claim the image scan → **Match evidence to the installation** → Save the checked result

Scan evidence is useful only when it belongs to the installation under review. Admission
reads the image decision, handles requests for another check and matches a worker's evidence
to its attempt. A tool list can be trusted only after that match.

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

The private worker claims scans here, and the Ops writer verifies the prepared evidence
before making the final save.

[Image records](../../../../events/tools/images/README.md) describe each saved
attempt. [Tool review](../../../review/README.md) checks permission for a retry.
[Ops](../../../../../apps/ops/src/dispatcher/images/README.md) verifies the evidence
and appends the result to the same stream.

### Business logic

```mermaid
flowchart TD
  decision{"Does the evidence match the installation?"} -->|Yes| yesPath["Prepare the result for saving"]
  decision -->|No| noPath["Refuse the evidence"]
```

- A retry depends on the member's permission and the installation revision.
- The history check confirms the original writer, claims and dates.

<details>
<summary>Technical details</summary>

[Hosted admission](../README.md) matches the worker’s evidence to the
installation before a tool list can be trusted.

</details>

## How to run or test it

Use the [admission tests](../README.md#how-to-run-or-test-it) and the
[import checks](../README.robot.md#verification).
