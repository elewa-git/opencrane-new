# Hosted tool images

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Hosted tool images

**Publishing a hosted tool**

Submit an exact image version → **Check the image for problems** → Decide whether the tool can run

A hosted tool arrives as a packaged image, and that exact version needs a saved check result
before it can run. The checks cover the publisher's signature, licences, known
vulnerabilities and malware. This area keeps the services involved in agreement about the
image and settings to use.

## What it is responsible for

Keep the image worker and the queue handler in agreement about the image to
check and the settings to use. Leave the decision to run a tool to the
[Catalogue](../catalogue/README.md).

## Main files

Use the [scan contract](contracts/README.md) to describe the worker callback
and the information it requests for one attempt. Use
[local inputs](inputs/README.md) to open the trusted files and assemble
the receipts from three checks. Use
[publisher verification](verification/README.md) to inspect the signature
and make sure the image files match the signed digest. Then
[check the licences](licences/README.md) in the same image bytes and
[look up vulnerabilities](vulnerabilities/README.md) in that package list.
The [Ops image walk](../../../apps/ops/src/dispatcher/images/image-walk.ts)
uses the [malware client](malware/README.md) to send every regular file to
the silo's private scanner. Only that walk may issue proof of a clean scan.

## How it connects

Ops starts the dispatcher that manages these jobs. The queue handler confirms each request
in the event log before handing it to the image worker.

[Ops](../../../apps/ops/README.md) starts the dispatcher. The
[handler](../hosted/registration/src/hosted-image-check.ts) confirms the request
in the event log before handing the job to the
[image worker](../../../infra/clamav/image-worker.mjs).

See [Tools](../README.md) for the full registration process.

### Business logic

```mermaid
flowchart TD
  decision{"Is the request confirmed in the event log?"} -->|Yes| yesPath["Hand it to the image worker"]
  decision -->|No| noPath["Hold back the scan"]
```

- The image files must match the digest that the publisher signed.
- Only the private scan of every regular file may prove that an image is free of detected
  malware.
- The catalogue makes the final decision about running the tool.

## How to run or test it

Run the type check from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/contracts -w libs/tools/images/verification -w libs/tools/images/inputs
nice -n 10 npm run typecheck -w libs/tools/images/licences -w libs/tools/images/vulnerabilities -w libs/tools/images/malware
```
