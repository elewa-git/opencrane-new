# Integration review checks

Exercise the publication flow from the administrator’s view.

## What it is responsible for

Start with a checked catalogue and simulate changed or missing replies. Verify that earlier
tool choices cannot be applied to a different revision.

## Main files

The [review cases](review-changes.spec.ts) cover edited settings. The [publication
cases](publication-ready.spec.ts) cover results that arrive after the original request.

## How it connects

Both suites render the [detail page](../../details/README.md) with the real [review
controls](../README.md). A controlled HTTP response supplies each server reply.

## How to run or test it

Run the [integration checks](../../README.md#how-to-run-or-test-it). Include an uncertain
save and a request made after the policy changed.
