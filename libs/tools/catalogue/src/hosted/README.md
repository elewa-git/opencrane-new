# Hosted tool images

An administrator needs to know which image a tool will use and what that image contains.

## What it is responsible for

Check the requested image against the operator’s trusted publisher, licence review
and vulnerability database. An unavailable check cannot authorise a tool.
For catalogue discovery, recheck the approved run before saving its list.

## Main files

- [hosted-verification.ts](hosted-verification.ts) checks the image and its platform.
- [hosted-cosign.ts](hosted-cosign.ts) verifies the publisher’s signature.
- [hosted-licences.ts](hosted-licences.ts) and [the Python checker](hosted-licences.py)
  compare the installed files and packages with the operator’s review.
- [hosted-vulnerabilities.ts](hosted-vulnerabilities.ts) checks the same packages with Grype.
- [hosted-capture.ts](hosted-capture.ts) matches an approved image to an observed run.

## How it connects

[Ops](../../../../../apps/ops/src/hosted-image-inputs.ts) supplies the image and
operator settings. The checker uses the [Computer licence policy](../../../../../apps/computer/check-licences.py).
These checks do not launch the image. The [capture tests](../../../../../apps/server/test/hosted-capture.test.ts)
supply a trusted transport to the [inventory reader](../inventory.ts).
Production hosted discovery remains unavailable.

## How to run or test it

See the [test guide](../../test/README.md) for the image checks.
Run `nice -n 10 npx vitest run apps/server/test/hosted-capture.test.ts`
from the repository root with the disposable NATS fixture available.
