# Hosted tool images

An administrator needs to know which image a tool will use and what that image contains.

## What it is responsible for

Check the requested image against the operator’s trusted publisher, licence review
and vulnerability database. An unavailable check cannot authorise a tool.
For catalogue discovery, recheck the approved run before saving its list.

## Main files

- [Registration](hosted-registration.ts) checks retries against the recorded installation.
- [Startup review](hosted-registration-review.ts) checks whether the tool needs a lasting secret.
- [Image jobs](hosted-image-check.ts) match each request to the saved attempt and recover missing work.
- [Admission types](hosted-admission.types.ts) distinguish the worker result from the current decision.
- [Image decisions](hosted-image-reader.ts) rebuild the outcome from the saved registration and checks.
- [Retry requests](hosted-request.ts) check the member and the saved revision before asking for another scan.
- [Private history](hosted-admission.ts) reads the stream and checks the dates, claims and saved fields.
- [The worker entry point](image-admission-writer.ts) lets the scanner claim and finish a check.
- [Scan evidence](image-scan-evidence.ts) checks that the image scanner issued the proof.
- [hosted-verification.ts](hosted-verification.ts) checks the image and its platform.
- [hosted-cosign.ts](hosted-cosign.ts) verifies the publisher’s signature.
- [hosted-licences.ts](hosted-licences.ts) and [the Python checker](hosted-licences.py)
  compare the installed files and packages with the operator’s review.
- [hosted-vulnerabilities.ts](hosted-vulnerabilities.ts) checks the same packages with Grype.
- [hosted-capture.ts](hosted-capture.ts) matches an approved image to an observed run.

## How it connects

The [Server routes](../../../../../apps/server/src/integrations/routes.ts) take the
registration and any request for a new check. The
[private worker](../../../../../infra/clamav/image-worker.mjs) must supply the exact
proof for the saved scan. A missing proof leaves the image without a decision.
[Ops](../../../../../apps/ops/src/dispatcher/hosted-image-inputs.ts) supplies the image and
operator settings. The checker uses the [Computer licence policy](../../../../../apps/computer/check-licences.py).
These checks do not launch the image. The [capture tests](../../../../../apps/server/test/hosted-capture.test.ts)
supply a trusted transport to the [inventory reader](../../../discovery/src/inventory.ts).
Production hosted discovery remains unavailable.

## How to run or test it

See the [test guide](../../test/README.md) for the image checks.
Run `nice -n 10 npx vitest run apps/server/test/hosted-capture.test.ts`
from the repository root with the disposable NATS fixture available.
