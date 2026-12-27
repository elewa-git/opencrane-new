# Hosted tool images

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool catalogue](../../README.md) › [Source](../README.md) › Hosted tool images

**Checking a hosted tool image**

Register the tool image → **Scan and verify its contents** → Match it to an approved run

A hosted tool arrives as a packaged image, so an administrator needs to know what is inside.
These checks cover its publisher, licences and known vulnerabilities. Production discovery
for hosted tools remains unavailable.

## What it is responsible for

Register the image and schedule its checks. [Hosted admission](../../../hosted/admission/README.md)
checks the saved evidence. [Capture](../../../hosted/capture/README.md) binds
a list of tools to one approved run.

## Main files

- [Registration](hosted-registration.ts) checks retries against the recorded installation.
- [Startup review](../../../credentials/startup/README.md) checks whether the tool needs a lasting secret.
- [Image jobs](hosted-image-check.ts) match each request to the saved attempt and recover missing work.
- [Admission types](../../../hosted/admission/src/hosted-admission.types.ts) distinguish the worker result from the current decision.
- [Image decisions](../../../hosted/admission/src/hosted-image-reader.ts) rebuild the outcome from the saved registration and checks.
- [Retry requests](../../../hosted/admission/src/hosted-request.ts) check the member and the saved revision before asking for another scan.
- [Private history](../../../hosted/admission/src/hosted-admission.ts) reads the stream and checks the dates, claims and saved fields.
- [Image checks](../../../hosted/admission/src/image-scan.ts) let the scanner claim a check and prepare its result.
- [The Ops writer](../../../../../apps/ops/src/dispatcher/images/image-admission-writer.ts)
  verifies the original proof before it saves a result.
- [Publisher verification](../../../images/verification/README.md) checks the image, platform and signature.
- [The licence checker](../../../images/licences/README.md)
  compares the installed files and packages with the operator’s review.
- [Vulnerability review](../../../images/vulnerabilities/README.md) checks the same packages with Grype.
- [Hosted capture](../../../hosted/capture/README.md) matches an approved image to an observed run.
  The [inventory methods](../../../../protocol/tools/requests/src/inventory.types.ts)
  restrict the transport to discovery and listing tools.

## How it connects

Server takes the registration, a private worker scans the image and Ops verifies the
original proof before saving a result.

The [Server routes](../../../../../apps/server/src/integrations/routes.ts) take the
registration and any request for a new check. The
[private worker](../../../../../infra/clamav/image-worker.mjs) must supply the exact
proof for the saved scan. A missing proof leaves the image without a decision.
[Ops](../../../../../apps/ops/src/dispatcher/hosted-image-inputs.ts) supplies the [image files](../../../images/inputs/README.md) and
operator settings. The checker uses the [Computer licence policy](../../../../../apps/computer/check-licences.py).
These checks do not launch the image. The [capture tests](../../../../../apps/server/test/tools/catalogue/review/hosted-capture.test.ts)
supply a trusted transport to the [catalogue agent](../../../../agents/catalogue/src/discover.ts).
Production hosted discovery remains unavailable.

### Business logic

```mermaid
flowchart TD
  decision{"Did Ops verify the original scan proof?"} -->|Yes| yesPath["Save the checked result"]
  decision -->|No| noPath["Leave the image undecided"]
```

- A request for another scan must come from a permitted member and match the saved revision.
- These checks never launch the image.

## How to run or test it

See the [test guide](../../test/README.md) for the image checks.
Run `nice -n 10 npx vitest run apps/server/test/tools/catalogue/review/hosted-capture.test.ts`
from the repository root with the disposable NATS fixture available.
